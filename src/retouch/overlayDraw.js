// Draws text and stickers on a 2D canvas. The preview layer and the full-size
// export both call drawOverlays with the same data and only a different
// matrix, so what is exported is what was shown.
import { faceOf } from "../lib/webFonts.js";
import { findPackSticker, getLoadedStickerPack } from "../stickers/index.js";
import { TEXT_PLATE_PAD, TEXT_PLATE_RADIUS } from "../constants/textStyle.js";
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
 * is something to see, press and drag before a word is typed; the hint is
 * set plainly, whatever spacing and plate the text will have.
 */
export function measureOverlay(overlay) {
  if (overlay.type !== "text") return overlayBox(overlay, null);
  const shown = isEmptyText(overlay) ? { ...overlay, text: EMPTY_TEXT_HINT, letterSpacing: 0, bgColor: "" } : overlay;
  return overlayBox(shown, measureText(shown));
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawText(ctx, overlay) {
  // Nothing typed yet: the hint stands in for it on screen, and nothing is drawn.
  if (isEmptyText(overlay)) return;
  const layout = measureText(overlay);
  const scale = overlay.size / EM;
  ctx.scale(scale, scale);
  const width = layout.width * EM;
  const height = layout.height * EM;
  const pitch = layout.lineHeight * EM;
  const top = -height / 2;
  // The plate lies under the whole block, the same margin all round (as in 切圖).
  if (overlay.bgColor) {
    const pad = TEXT_PLATE_PAD * EM;
    ctx.fillStyle = overlay.bgColor;
    roundedRect(ctx, -width / 2 - pad, top - pad, width + pad * 2, height + pad * 2, TEXT_PLATE_RADIUS * EM);
    ctx.fill();
  }
  ctx.font = fontCss(overlay);
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  // A line drawn whole hangs from the block's left edge, middle or right
  // edge. With letter spacing its characters are placed one by one from the
  // line's own left end.
  const spaced = Boolean(layout.glyphs);
  ctx.textAlign = spaced ? "left" : overlay.align;
  const anchor = overlay.align === "left" ? -width / 2 : overlay.align === "right" ? width / 2 : 0;
  const leftOf = (i) => anchor - (overlay.align === "left" ? 0 : overlay.align === "right" ? layout.widths[i] * EM : (layout.widths[i] * EM) / 2);
  const each = (paint) =>
    layout.lines.forEach((line, i) => {
      if (!line) return;
      const y = top + (i + 0.5) * pitch;
      if (!spaced) paint(line, anchor, y);
      else for (const glyph of layout.glyphs[i]) paint(glyph.char, leftOf(i) + glyph.x * EM, y);
    });
  // Every outline first, then every fill, so one line's outline never covers
  // the letters of the line above (or one letter's the letter before it).
  if (overlay.strokeWidth > 0) {
    ctx.strokeStyle = overlay.strokeColor;
    ctx.lineWidth = overlay.strokeWidth;
    each((string, x, y) => ctx.strokeText(string, x, y));
  }
  ctx.fillStyle = overlay.fill;
  each((string, x, y) => ctx.fillText(string, x, y));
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
