import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { createEffects, drawStrokes, eraseStroke, freeCanvas } from "./brushDraw.js";
import { appendPoint, brushWidth, finishStroke, isEffect } from "./brushes.js";
import { applyMatrix, photoToSurface, surfaceToPhoto } from "./overlays.js";

const fit = (canvas, width, height) => {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
};

/**
 * Brush strokes over the photo: mosaic, blur and doodles. It sits exactly over
 * the engine's canvas (`style`) and has as many pixels, and paints through the
 * same matrix the export uses. It takes no pointer events of its own: the
 * page's viewport owns them (it must tell one finger from a pinch) and drives
 * a stroke through the handle:
 *   sync(glCanvas)  call right after the engine drew, in the same task, while
 *                   the WebGL picture can still be read; repaints the layer
 *   start(event)    a press; false when it missed the photo
 *   move(event), end(), cancel()
 * onCommit(stroke) gets a finished stroke and returns false to refuse it.
 */
const BrushLayer = forwardRef(function BrushLayer({ strokes, uvMatrix, aspect, style, hidden, active, brush, onCommit }, ref) {
  const rootRef = useRef(null);
  const paintRef = useRef(null);
  const propsRef = useRef(null);
  propsRef.current = { strokes, uvMatrix, aspect, hidden, active, brush, onCommit };
  const stateRef = useRef(null);
  // base: a copy of the retouched picture, which mosaic and blur read;
  // committed: the finished strokes, kept while a new one is being drawn.
  if (!stateRef.current) stateRef.current = { base: null, effects: null, committed: null, committedFresh: false, scratch: {}, live: null, frame: 0 };

  const repaint = () => {
    const state = stateRef.current;
    const canvas = paintRef.current;
    const { strokes: list, uvMatrix: matrix, aspect: shape, hidden: off, active: on } = propsRef.current;
    if (!canvas) return;
    const { width, height } = canvas;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (off || !(width > 0 && height > 0)) return;
    const toSurface = photoToSurface(matrix, shape, width, height);
    const options = { region: { x: 0, y: 0, width, height }, effects: state.effects, scratch: state.scratch };
    const live = state.live;
    // A mosaic drawn while doodles exist belongs under them: everything is drawn again in order.
    if (!on || (live && isEffect(live.tool) && list.some((stroke) => stroke.tool === "doodle"))) {
      drawStrokes(ctx, live ? [...list, live] : list, toSurface, options);
      return;
    }
    if (list.length) {
      if (!state.committed) state.committed = document.createElement("canvas");
      if (!state.committedFresh || state.committed.width !== width || state.committed.height !== height) {
        fit(state.committed, width, height);
        const cctx = state.committed.getContext("2d");
        cctx.setTransform(1, 0, 0, 1, 0, 0);
        cctx.clearRect(0, 0, width, height);
        drawStrokes(cctx, list, toSurface, options);
        state.committedFresh = true;
      }
      ctx.drawImage(state.committed, 0, 0);
    }
    if (!live) return;
    if (live.tool === "erase") eraseStroke(ctx, live, toSurface);
    else drawStrokes(ctx, [live], toSurface, options);
  };

  const schedule = () => {
    const state = stateRef.current;
    if (state.frame) return;
    state.frame = requestAnimationFrame(() => {
      state.frame = 0;
      repaint();
    });
  };

  // Screen point → photo point, read from where the layer is right now.
  const photoPoint = (event, mustHit) => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || !(rect.width > 0 && rect.height > 0)) return null;
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (mustHit && (x < 0 || y < 0 || x > rect.width || y > rect.height)) return null;
    const { uvMatrix: matrix, aspect: shape } = propsRef.current;
    return applyMatrix(surfaceToPhoto(matrix, shape, rect.width, rect.height), x, y);
  };

  useImperativeHandle(ref, () => ({
    sync(glCanvas) {
      const state = stateRef.current;
      const canvas = paintRef.current;
      if (!canvas || !glCanvas || !(glCanvas.width > 0 && glCanvas.height > 0)) return;
      const { strokes: list, hidden: off, active: on } = propsRef.current;
      fit(canvas, glCanvas.width, glCanvas.height);
      state.effects?.release();
      state.effects = null;
      state.committedFresh = false;
      if (!off && (on || list.some((stroke) => isEffect(stroke.tool)))) {
        if (!state.base) state.base = document.createElement("canvas");
        fit(state.base, glCanvas.width, glCanvas.height);
        const ctx = state.base.getContext("2d");
        ctx.globalCompositeOperation = "copy";
        ctx.drawImage(glCanvas, 0, 0);
        state.effects = createEffects(state.base, { x: 0, y: 0, width: glCanvas.width, height: glCanvas.height });
      } else if (!off) {
        freeCanvas(state.base);
        state.base = null;
      }
      if (!on) {
        freeCanvas(state.committed);
        state.committed = null;
      }
      repaint();
    },
    start(event) {
      const state = stateRef.current;
      const { active: on, hidden: off, brush: setting } = propsRef.current;
      if (!on || off || state.live) return false;
      const at = photoPoint(event, true);
      if (!at) return false;
      const tool = setting.tool;
      state.live = { tool, size: brushWidth(tool, setting.sizes[tool]), strength: setting.strengths[tool], color: setting.color, points: [at[0], at[1]], brush: setting };
      schedule();
      return true;
    },
    move(event) {
      const live = stateRef.current.live;
      if (!live) return;
      // The browser may fold several moves into one event; the points between are kept.
      const events = event.nativeEvent?.getCoalescedEvents?.() || [];
      let added = false;
      for (const step of events.length ? events : [event]) {
        const at = photoPoint(step, false);
        if (at && appendPoint(live.points, at[0], at[1], Math.max(live.size * 0.08, 0.0005))) added = true;
      }
      if (added) schedule();
    },
    end() {
      const state = stateRef.current;
      const live = state.live;
      if (!live) return;
      state.live = null;
      const stroke = finishStroke(live.brush, live.points);
      // An accepted stroke stays on screen as drawn until the page renders it
      // for good (sync); a refused one is wiped now.
      if (!stroke || propsRef.current.onCommit(stroke) === false) schedule();
    },
    cancel() {
      const state = stateRef.current;
      if (!state.live) return;
      state.live = null;
      schedule();
    },
  }));

  useEffect(() => () => {
    const state = stateRef.current;
    if (state.frame) cancelAnimationFrame(state.frame);
    state.effects?.release();
    freeCanvas(state.base);
    freeCanvas(state.committed);
    freeCanvas(state.scratch.canvas);
    // Nothing is left pointing at an emptied canvas (the next sync makes new ones).
    Object.assign(state, { frame: 0, effects: null, base: null, committed: null, committedFresh: false, scratch: {}, live: null });
  }, []);

  return (
    <div ref={rootRef} className="retouch-brush" style={style}>
      <canvas ref={paintRef} className="retouch-brush__paint" aria-hidden="true" />
    </div>
  );
});

export default BrushLayer;
