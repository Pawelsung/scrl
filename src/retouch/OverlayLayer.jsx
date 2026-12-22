import React, { useEffect, useMemo, useRef } from "react";
import { RotateCw, X } from "lucide-react";
import { useStickerPacksVersion } from "../stickers/useStickerPack.js";
import { loadStickerPack } from "../stickers/index.js";
import { drawOverlays, fontCss, measureOverlay } from "./overlayDraw.js";
import { keepFocusAfterRemove } from "./overlayFocus.js";
import {
  EMPTY_TEXT_HINT,
  applyMatrix,
  boxOnSurface,
  hitTest,
  isEmptyText,
  isMirrored,
  matrixScale,
  moveOverlay,
  photoToSurface,
  removeOverlay,
  replaceOverlay,
  surfaceToPhoto,
  transformOverlay,
} from "./overlays.js";

// The painted layer is never larger than this on a side, however far the
// photo is zoomed in.
const MAX_PAINT_SIDE = 4096;
// A finger reaches this far around a small overlay (screen pixels).
const TOUCH_SLACK = 12;
const KEY_STEP = 4;
// The hint is drawn a little smaller than the room measured for it, so it does
// not touch its dashed box.
const HINT_SCALE = 0.85;
// A press on an overlay that moves less than this many pixels is a tap.
const TAP_SLOP = 6;
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
let dragCount = 0;

/**
 * Text and stickers over the photo. It sits exactly over the engine's canvas
 * (`style`, `width` × `height` in screen pixels) and paints through the same
 * matrix the export uses. While `active` (the tool is open) an overlay can be
 * picked, dragged, resized, turned and deleted; a press that misses them all
 * falls through to the photo, which pans as usual. A text with nothing in it
 * shows a dashed box with a hint, drawn here and never by the export; a tap
 * on it calls onEditText(id) so its field can take the keyboard. While the
 * tool is closed and `hintsTappable`, the hints still take presses and carry
 * their text's id (data-text-hint): the page tells a tap from a pan.
 * onChange(overlays, historyKey): one drag is one undo step.
 */
export default function OverlayLayer({ overlays, uvMatrix, aspect, width, height, style, active, hidden, selectedId, fontEpoch, onSelect, onChange, onEditText, hintsTappable = false }) {
  const rootRef = useRef(null);
  const paintRef = useRef(null);
  const boxRef = useRef(null);
  const dragRef = useRef(null);
  const wantFocusRef = useRef(false);
  const packsVersion = useStickerPacksVersion();

  // Packs in use are fetched even when the sticker list was never opened
  // (after an undo, or when the page comes back from the other tab).
  useEffect(() => {
    for (const overlay of overlays) if (overlay.type === "sticker") loadStickerPack(overlay.packId).catch(() => {});
  }, [overlays]);

  const toSurface = useMemo(() => photoToSurface(uvMatrix, aspect, width, height), [uvMatrix, aspect, width, height]);

  // ---- Paint ----------------------------------------------------------------

  useEffect(() => {
    const canvas = paintRef.current;
    if (!canvas || !(width > 0 && height > 0)) return;
    const density = Math.min(window.devicePixelRatio || 1, MAX_PAINT_SIDE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * density));
    const h = Math.max(1, Math.round(height * density));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!hidden) drawOverlays(ctx, overlays, photoToSurface(uvMatrix, aspect, w, h));
  }, [overlays, uvMatrix, aspect, width, height, hidden, fontEpoch, packsVersion]);

  // ---- Pointer --------------------------------------------------------------

  // Screen point → photo point, read from where the layer is right now.
  const photoPoint = (clientX, clientY) => {
    const rect = rootRef.current.getBoundingClientRect();
    const [x, y] = applyMatrix(surfaceToPhoto(uvMatrix, aspect, rect.width, rect.height), clientX - rect.left, clientY - rect.top);
    return { x, y };
  };

  const begin = (event, kind, overlay) => {
    event.stopPropagation();
    // A second finger must not start another drag or pan the photo underneath.
    if (dragRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragCount += 1;
    dragRef.current = { id: event.pointerId, kind, overlay, x: event.clientX, y: event.clientY, key: `overlay:drag:${dragCount}` };
  };

  const onLayerDown = (event) => {
    if (!active || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (dragRef.current) {
      event.stopPropagation();
      return;
    }
    const slack = (event.pointerType === "mouse" ? 0 : TOUCH_SLACK) / (matrixScale(toSurface) || 1);
    const id = hitTest(overlays, measureOverlay, photoPoint(event.clientX, event.clientY), slack);
    if (!id) {
      // Missed: nothing is selected, and the press goes on to pan the photo.
      onSelect(null);
      return;
    }
    onSelect(id);
    begin(event, "move", overlays.find((item) => item.id === id));
    // The box takes the keyboard (arrows, Delete). When this press is what
    // selected the overlay, the box is not drawn yet: the effect below waits.
    wantFocusRef.current = true;
  };

  const onMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const rect = rootRef.current.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    let next;
    if (drag.kind === "move") {
      next = moveOverlay(drag.overlay, event.clientX - drag.x, event.clientY - drag.y, surfaceToPhoto(uvMatrix, aspect, rect.width, rect.height), aspect);
    } else {
      const surface = photoToSurface(uvMatrix, aspect, rect.width, rect.height);
      const [cx, cy] = applyMatrix(surface, drag.overlay.x, drag.overlay.y);
      const centre = { x: rect.left + cx, y: rect.top + cy };
      next = transformOverlay(drag.overlay, centre, { x: drag.x, y: drag.y }, { x: event.clientX, y: event.clientY }, isMirrored(surface));
    }
    onChange(replaceOverlay(overlays, next.id, next), drag.key);
  };

  const onEnd = (event) => {
    const drag = dragRef.current;
    if (drag?.id !== event.pointerId) return;
    dragRef.current = null;
    // A tap, not a drag, on the hint of an empty text: time to type it.
    const tapped = event.type === "pointerup" && drag.kind === "move" && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <= TAP_SLOP;
    if (tapped && isEmptyText(drag.overlay)) {
      // Its field takes the keyboard, not the box: the press that asked the
      // box to focus must not win after the field has it.
      wantFocusRef.current = false;
      onEditText?.(drag.overlay.id);
    }
  };

  const selected = active && !hidden ? overlays.find((item) => item.id === selectedId) : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const box = useMemo(() => (selected ? boxOnSurface(selected, measureOverlay(selected), toSurface) : null), [selected, toSurface, fontEpoch]);

  // The hint of every text still empty, laid out exactly like its selection box.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hints = useMemo(
    () =>
      hidden
        ? []
        : overlays.filter(isEmptyText).map((overlay) => ({
            id: overlay.id,
            box: boxOnSurface(overlay, measureOverlay(overlay), toSurface),
            font: fontCss(overlay, overlay.size * (matrixScale(toSurface) || 1) * HINT_SCALE),
          })),
    [overlays, toSurface, hidden, fontEpoch],
  );

  useEffect(() => {
    if (!wantFocusRef.current || !boxRef.current) return;
    wantFocusRef.current = false;
    boxRef.current.focus({ preventScroll: true });
  });

  // The box goes with what it held, and focus with the box: it moves into the
  // tool's panel (overlayFocus.js).
  const remove = () => {
    onChange(removeOverlay(overlays, selected.id), null);
    onSelect(null);
    keepFocusAfterRemove(boxRef.current);
  };

  const onKeyDown = (event) => {
    if (!selected) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove();
      return;
    }
    if (event.key === "Escape") {
      onSelect(null);
      return;
    }
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const step = event.shiftKey ? KEY_STEP * 5 : KEY_STEP;
    const next = moveOverlay(selected, arrow[0] * step, arrow[1] * step, surfaceToPhoto(uvMatrix, aspect, width, height), aspect);
    onChange(replaceOverlay(overlays, next.id, next), `overlay:key:${selected.id}`);
  };

  const dragProps = { onPointerMove: onMove, onPointerUp: onEnd, onPointerCancel: onEnd, onLostPointerCapture: onEnd };

  return (
    <div
      ref={rootRef}
      className={`retouch-overlays ${active ? "is-active" : ""}`}
      style={style}
      onPointerDown={onLayerDown}
      {...dragProps}
      onDoubleClick={(event) => {
        // Two quick taps on an overlay must not zoom the photo.
        if (active && hitTest(overlays, measureOverlay, photoPoint(event.clientX, event.clientY))) event.stopPropagation();
      }}
    >
      <canvas ref={paintRef} className="retouch-overlays__paint" aria-hidden="true" />
      {hints.map(({ id, box: at, font }) => (
        <div
          key={id}
          className={`retouch-overlays__hint ${hintsTappable ? "is-tappable" : ""}`}
          data-text-hint={hintsTappable ? id : undefined}
          aria-hidden="true"
          style={{
            width: `${at.width}px`,
            height: `${at.height}px`,
            font,
            transform: `translate(${at.cx}px, ${at.cy}px) matrix(${at.matrix.join(", ")}, 0, 0) translate(-50%, -50%)`,
          }}
        >
          <span>{EMPTY_TEXT_HINT}</span>
        </div>
      ))}
      {selected && box && (
        <div
          ref={boxRef}
          className="retouch-overlays__box"
          style={{
            width: `${box.width}px`,
            height: `${box.height}px`,
            transform: `translate(${box.cx}px, ${box.cy}px) matrix(${box.matrix.join(", ")}, 0, 0) translate(-50%, -50%)`,
          }}
          tabIndex={0}
          role="group"
          aria-label={`${selected.type === "text" ? "選取的文字" : "選取的貼紙"}：方向鍵移動，Delete 刪除`}
          onKeyDown={onKeyDown}
        >
          <button
            type="button"
            className="retouch-overlays__handle retouch-overlays__handle--delete"
            aria-label="刪除"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={remove}
          >
            <span><X size={14} strokeWidth={2} aria-hidden="true" /></span>
          </button>
          <span
            className="retouch-overlays__handle retouch-overlays__handle--transform"
            aria-hidden="true"
            onPointerDown={(event) => {
              if (event.pointerType === "mouse" && event.button !== 0) return;
              begin(event, "transform", selected);
            }}
          >
            <span><RotateCw size={14} strokeWidth={2} aria-hidden="true" /></span>
          </span>
        </div>
      )}
    </div>
  );
}
