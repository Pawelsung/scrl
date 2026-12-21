// Draws text and stickers on a 2D canvas. The preview layer and the full-size
// export both call drawOverlays with the same data and only a different
// matrix, so what is exported is what was shown.
import { faceOf } from "../lib/webFonts.js";
import { findPackSticker, getLoadedStickerPack } from "../stickers/index.js";
import { EMPTY_TEXT_HINT, isEmptyText, overlayBox, textLayout } from "./overlays.js";

// Texts are laid out with a 100px font and scaled, so measuring does not
// depend on how large the text ends up.
const EM = 100;

export function fontCss(overlay, px = EM) {
  const { weight, style } = faceOf(overlay.fontStyle);
  return `${style} ${weight} ${px}px ${overlay.fontFamily}`;
}

let measureContext = null;

/** Lines and box of a text overlay, in font sizes (see overlays.textLayout). */
export function measureText(overlay) {
  if (!measureContext) measureContext = document.createElement("canvas").getContext("2d");
  measureContext.font = fontCss(overlay);
  return textLayout(overlay, (line) => measureContext.measureText(line).width / EM);
}

/** The sticker artwork once its pack has loaded, otherwise null. */
export const stickerArt = (overlay) => findPackSticker(getLoadedStickerPack(overlay.packId), overlay.stickerId);

/**
 * Box of any overlay in photo units, measuring a text with the fonts loaded
 * now. An empty text takes the room of the hint shown in its place, so there
 * is something to see, press and drag before a word is typed.
 */
export const measureOverlay = (overlay) =>
  overlayBox(overlay, overlay.type === "text" ? measureText(isEmptyText(overlay) ? { ...overlay, text: EMPTY_TEXT_HINT } : overlay) : null);

function drawText(ctx, overlay) {
  const layout = measureText(overlay);
  const scale = overlay.size / EM;
  ctx.scale(scale, scale);
  ctx.font = fontCss(overlay);
  ctx.textBaseline = "middle";
  ctx.textAlign = overlay.align;
  ctx.lineJoin = "round";
  const x = overlay.align === "left" ? (-layout.width * EM) / 2 : overlay.align === "right" ? (layout.width * EM) / 2 : 0;
  const pitch = (layout.height / layout.lines.length) * EM;
  const top = (-layout.height * EM) / 2;
  // Every outline first, then every fill, so one line's outline never covers
  // the letters of the line above.
  if (overlay.strokeWidth > 0) {
    ctx.strokeStyle = overlay.strokeColor;
    ctx.lineWidth = overlay.strokeWidth;
    layout.lines.forEach((line, i) => line && ctx.strokeText(line, x, top + (i + 0.5) * pitch));
  }
  ctx.fillStyle = overlay.fill;
  layout.lines.forEach((line, i) => line && ctx.fillText(line, x, top + (i + 0.5) * pitch));
}

function drawSticker(ctx, overlay) {
  const art = stickerArt(overlay);
  // A pack that has not arrived draws nothing; the export waits for it.
  if (!art) return;
  const box = overlayBox(overlay);
  ctx.translate(-box.width / 2, -box.height / 2);
  ctx.scale(box.width / art.viewBox[0], box.height / art.viewBox[1]);
  ctx.globalAlpha = overlay.opacity;
  ctx.fillStyle = overlay.fill || art.color;
  ctx.fill(new Path2D(art.d), art.fillRule || "nonzero");
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {object[]} overlays  params.overlays
 * @param {number[]} toSurface  overlays.photoToSurface's matrix for this canvas
 */
export function drawOverlays(ctx, overlays, toSurface) {
  for (const overlay of overlays) {
    ctx.save();
    ctx.setTransform(...toSurface);
    ctx.translate(overlay.x, overlay.y);
    ctx.rotate((overlay.rotation * Math.PI) / 180);
    if (overlay.flip) ctx.scale(-1, 1);
    if (overlay.type === "text") drawText(ctx, overlay);
    else drawSticker(ctx, overlay);
    ctx.restore();
  }
}
