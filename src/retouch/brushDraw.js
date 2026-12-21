// Draws brush strokes and the border on a 2D canvas. The preview layer and the
// full-size export both call drawStrokes with the same data and only a
// different matrix, so what is exported is what was shown.
import { boxBlur, effectPlan, isEffect, strokeBounds } from "./brushes.js";
import { matrixScale } from "./overlays.js";

// Masked strokes are put together on a scratch canvas no larger than this on
// a side, a piece at a time, so a stroke right across a full-size export never
// needs a second full-size canvas.
const TILE = 2048;

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function freeCanvas(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * `region` of `source` shrunk to cols × rows. It goes down by halves, so each
 * small pixel is the average of everything it stands for, not a sample of it.
 */
function shrink(source, region, cols, rows) {
  let from = source;
  let box = region;
  let owned = null;
  for (;;) {
    const width = Math.max(cols, Math.ceil(box.width / 2));
    const height = Math.max(rows, Math.ceil(box.height / 2));
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(from, box.x, box.y, box.width, box.height, 0, 0, width, height);
    freeCanvas(owned);
    owned = canvas;
    if (width === cols && height === rows) return canvas;
    from = canvas;
    box = { x: 0, y: 0, width, height };
  }
}

/**
 * The mosaic and blurred versions of a picture, made when first asked for and
 * kept until release(). `source` is a canvas holding the finished retouch and
 * `region` the picture's box inside it; strokes only ever read from here, so
 * a mosaic never picks up a doodle or another mosaic.
 */
export function createEffects(source, region) {
  const made = new Map();
  return {
    get(stroke, unit) {
      const plan = effectPlan(stroke.tool, stroke.strength, region.width, region.height, unit);
      let entry = made.get(plan.key);
      if (!entry) {
        const canvas = shrink(source, region, plan.cols, plan.rows);
        if (plan.radius) {
          const ctx = canvas.getContext("2d");
          const pixels = ctx.getImageData(0, 0, plan.cols, plan.rows);
          boxBlur(pixels.data, plan.cols, plan.rows, plan.radius);
          ctx.putImageData(pixels, 0, 0);
        }
        entry = { canvas, smooth: plan.smooth };
        made.set(plan.key, entry);
      }
      return entry;
    },
    release() {
      for (const entry of made.values()) freeCanvas(entry.canvas);
      made.clear();
    },
  };
}

/** Strokes or fills one stroke's line in photo units; the context's matrix is already set. */
function trace(ctx, stroke, color) {
  const p = stroke.points;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = stroke.size;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (p.length < 4) {
    ctx.arc(p[0], p[1], stroke.size / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(p[0], p[1]);
  // Through the midpoints, so the kept points bend the line instead of kinking it.
  for (let i = 2; i + 3 < p.length; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
  ctx.lineTo(p[p.length - 2], p[p.length - 1]);
  ctx.stroke();
}

/** Rubs a stroke's line out of whatever the context holds. `toSurface`: its matrix. */
export function eraseStroke(ctx, stroke, toSurface) {
  ctx.save();
  ctx.setTransform(...toSurface);
  ctx.globalCompositeOperation = "destination-out";
  trace(ctx, stroke, "#000000");
  ctx.restore();
}

/**
 * Paints strokes on `ctx`: every mosaic and blur first, then every doodle, so
 * a doodle is never blurred. An eraser only takes away from the strokes made
 * before it.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object[]} strokes  params.strokes
 * @param {number[]} toSurface  overlays.photoToSurface's matrix for this canvas
 * @param {{ region: object, effects?: object, scratch?: object }} options
 *   region   the picture's box on the canvas, in pixels; nothing is painted outside it
 *   effects  createEffects' result; needed when a mosaic or blur stroke is drawn
 *   scratch  { canvas } kept between calls, so the preview does not make a new one each time
 */
export function drawStrokes(ctx, strokes, toSurface, { region, effects, scratch = {} }) {
  if (!strokes.length) return;
  const unit = matrixScale(toSurface);
  const erasersAfter = (index) => strokes.filter((stroke, i) => i > index && stroke.tool === "erase");

  const paint = (stroke, index) => {
    const bounds = strokeBounds(stroke, toSurface, region);
    if (!bounds) return;
    const erasers = erasersAfter(index).filter((eraser) => strokeBounds(eraser, toSurface, bounds));
    const effect = isEffect(stroke.tool) ? effects?.get(stroke, unit) : null;
    if (isEffect(stroke.tool) && !effect) return;
    if (!effect && !erasers.length) {
      // A plain line nothing rubs out goes straight onto the picture.
      ctx.save();
      ctx.beginPath();
      ctx.rect(region.x, region.y, region.width, region.height);
      ctx.clip();
      ctx.setTransform(...toSurface);
      trace(ctx, stroke, stroke.color);
      ctx.restore();
      return;
    }
    for (let ty = bounds.y; ty < bounds.y + bounds.height; ty += TILE) {
      for (let tx = bounds.x; tx < bounds.x + bounds.width; tx += TILE) {
        const tw = Math.min(TILE, bounds.x + bounds.width - tx);
        const th = Math.min(TILE, bounds.y + bounds.height - ty);
        if (!scratch.canvas) scratch.canvas = makeCanvas(tw, th);
        const tile = scratch.canvas;
        if (tile.width < tw) tile.width = tw;
        if (tile.height < th) tile.height = th;
        const tctx = tile.getContext("2d");
        const shifted = [toSurface[0], toSurface[1], toSurface[2], toSurface[3], toSurface[4] - tx, toSurface[5] - ty];
        tctx.setTransform(1, 0, 0, 1, 0, 0);
        tctx.globalCompositeOperation = "source-over";
        tctx.clearRect(0, 0, tile.width, tile.height);
        tctx.setTransform(...shifted);
        trace(tctx, stroke, effect ? "#000000" : stroke.color);
        for (const eraser of erasers) eraseStroke(tctx, eraser, shifted);
        if (effect) {
          // Keep the line's shape, swap its ink for the mosaic or the blur.
          tctx.setTransform(1, 0, 0, 1, 0, 0);
          tctx.globalCompositeOperation = "source-in";
          tctx.imageSmoothingEnabled = effect.smooth;
          tctx.imageSmoothingQuality = "high";
          tctx.drawImage(effect.canvas, region.x - tx, region.y - ty, region.width, region.height);
          tctx.globalCompositeOperation = "source-over";
        }
        ctx.drawImage(tile, 0, 0, tw, th, tx, ty, tw, th);
      }
    }
  };

  // Every mosaic and blur is made before anything is painted: on the export
  // the picture they are made from is the very canvas being painted on.
  for (const stroke of strokes) if (isEffect(stroke.tool)) effects?.get(stroke, unit);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  strokes.forEach((stroke, index) => isEffect(stroke.tool) && paint(stroke, index));
  strokes.forEach((stroke, index) => stroke.tool === "doodle" && paint(stroke, index));
  ctx.restore();
}

/**
 * Fills the border around the picture. `layout` is frame.framedLayout's (or
 * any { content, insets }): the picture sits at insets.left, insets.top. It is
 * painted last, so it also trims whatever hangs over the picture's edge.
 */
export function drawFrame(ctx, color, layout) {
  const { insets, content } = layout;
  const width = content.width + insets.left + insets.right;
  const height = content.height + insets.top + insets.bottom;
  const x = insets.left;
  const y = insets.top;
  const r = Math.min(insets.radius || 0, content.width / 2, content.height / 2);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  // The picture's own box is left open (even-odd), with round corners if asked.
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + content.width - r, y);
  ctx.arcTo(x + content.width, y, x + content.width, y + r, r);
  ctx.lineTo(x + content.width, y + content.height - r);
  ctx.arcTo(x + content.width, y + content.height, x + content.width - r, y + content.height, r);
  ctx.lineTo(x + r, y + content.height);
  ctx.arcTo(x, y + content.height, x, y + content.height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
  ctx.fill("evenodd");
  ctx.restore();
}
