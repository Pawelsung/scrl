// Text and stickers placed on the photo, as plain numbers so it can be tested.
//
// An overlay is stuck to the photo, not to the screen: x and y are its centre
// in photo units (y runs 0..1 down the photo, x runs 0..aspect across it, the
// same units as heal.js), `size` is a fraction of the photo's height (a text's
// font size, a sticker's longer side) and `rotation` is degrees clockwise on
// the unturned photo. Cropping, turning or mirroring the photo therefore
// carries the overlays along, and the preview and the full-size export read
// the same numbers. `flip` draws the overlay mirrored on the photo: one added
// while the photo is shown mirrored gets it, so it reads the right way round.
// A text's outline and letter spacing are hundredths of its font size, and
// its line pitch and plate are in font sizes, so it keeps its look at any
// size. Drawing is in overlayDraw.js.
import { FONT_OPTIONS } from "../constants/editor.js";
import { TEXT_ALIGNS, TEXT_BASE_FONT_SIZE, TEXT_FONT_STYLES, TEXT_LETTER_SPACING, TEXT_LINE_HEIGHT_RANGE, TEXT_PLATE_PAD, TEXT_STROKE_WIDTH } from "../constants/textStyle.js";
import { isValidPackId, isValidStickerId } from "../stickers/index.js";

export const MAX_OVERLAYS = 40;
export const MAX_TEXT_LENGTH = 500;
export const TEXT_SIZE_MIN = 0.01;
export const TEXT_SIZE_MAX = 0.6;
export const STICKER_SIZE_MIN = 0.03;
export const STICKER_SIZE_MAX = 1.5;
export const DEFAULT_TEXT_SIZE = 0.08;
export const DEFAULT_STICKER_SIZE = 0.25;
export const MAX_TEXT_STROKE = TEXT_STROKE_WIDTH.max;
/** Line pitch of a text, in font sizes, until 行距 is set: what every text had before it could be. */
export const TEXT_LINE_HEIGHT = 1.2;
export const DEFAULT_FONT_FAMILY = FONT_OPTIONS[0].value;
/** Shown on the photo in place of a text that has nothing in it yet. Never exported. */
export const EMPTY_TEXT_HINT = "點這裡輸入文字";

const FONT_STYLES = TEXT_FONT_STYLES;
const ALIGNS = TEXT_ALIGNS;
const OVERLAY_ID = /^[a-z0-9-]{1,40}$/;
const HEX = /^#[0-9a-f]{6}$/i;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
// Six decimals: far finer than a pixel, and it keeps undo snapshots comparable.
const tidy = (value) => Math.round(value * 1e6) / 1e6 || 0;
const color = (value, fallback) => (typeof value === "string" && HEX.test(value) ? value.toLowerCase() : fallback);

/** Degrees folded into -180 (exclusive) .. 180, to one decimal. */
export function normalizeAngle(degrees) {
  const value = Number(degrees);
  if (!Number.isFinite(value)) return 0;
  const folded = ((((value + 180) % 360) + 360) % 360) - 180;
  return Math.round((folded === -180 ? 180 : folded) * 10) / 10 || 0;
}

const sizeLimits = (type) => (type === "sticker" ? [STICKER_SIZE_MIN, STICKER_SIZE_MAX] : [TEXT_SIZE_MIN, TEXT_SIZE_MAX]);

function normalizeOverlay(item) {
  const type = item?.type;
  if (type !== "text" && type !== "sticker") return null;
  if (typeof item.id !== "string" || !OVERLAY_ID.test(item.id)) return null;
  const x = Number(item.x);
  const y = Number(item.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const [min, max] = sizeLimits(type);
  const base = {
    id: item.id,
    type,
    // The centre stays on the photo so nothing can be lost off its edge. The
    // photo's shape is not known here; 8 is wider than any photo that loads.
    x: tidy(clamp(x, 0, 8)),
    y: tidy(clamp(y, 0, 1)),
    size: tidy(clamp(Number(item.size) || (type === "sticker" ? DEFAULT_STICKER_SIZE : DEFAULT_TEXT_SIZE), min, max)),
    rotation: normalizeAngle(item.rotation),
    flip: Boolean(item.flip),
  };
  if (type === "text") {
    return {
      ...base,
      text: String(item.text ?? "").slice(0, MAX_TEXT_LENGTH),
      fontFamily: typeof item.fontFamily === "string" && item.fontFamily.trim() ? item.fontFamily.slice(0, 200) : DEFAULT_FONT_FAMILY,
      fontStyle: FONT_STYLES.includes(item.fontStyle) ? item.fontStyle : "normal",
      align: ALIGNS.includes(item.align) ? item.align : "center",
      fill: color(item.fill, "#ffffff"),
      // A text saved before these three could be set has none of them: it
      // keeps the pitch it was drawn with, no extra spacing and no plate.
      lineHeight: Math.round(clamp(Number(item.lineHeight) || TEXT_LINE_HEIGHT, TEXT_LINE_HEIGHT_RANGE.min, TEXT_LINE_HEIGHT_RANGE.max) * 100) / 100,
      letterSpacing: clamp(Math.round(Number(item.letterSpacing) || 0), TEXT_LETTER_SPACING.min, TEXT_LETTER_SPACING.max),
      bgColor: color(item.bgColor, ""),
      strokeWidth: clamp(Math.round(Number(item.strokeWidth) || 0), 0, MAX_TEXT_STROKE),
      strokeColor: color(item.strokeColor, "#2b2622"),
    };
  }
  if (!isValidPackId(item.packId) || !isValidStickerId(item.stickerId)) return null;
  return {
    ...base,
    packId: item.packId,
    stickerId: item.stickerId,
    // Width / height of the artwork, kept so the box is known before the pack loads.
    ratio: tidy(clamp(Number(item.ratio) || 1, 0.05, 20)),
    fill: color(item.fill, "#ffffff"),
    opacity: Math.round(clamp(Number(item.opacity ?? 1) || 1, 0.1, 1) * 100) / 100,
  };
}

export function normalizeOverlays(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const clean = [];
  for (const item of list) {
    const overlay = normalizeOverlay(item);
    if (!overlay || seen.has(overlay.id)) continue;
    seen.add(overlay.id);
    clean.push(overlay);
  }
  // When there are too many, the oldest go.
  return clean.slice(-MAX_OVERLAYS);
}

/** A text with nothing to draw: the photo shows a hint in its place and the export leaves it out. */
export const isEmptyText = (overlay) => overlay?.type === "text" && !String(overlay.text ?? "").trim();

/** What the export draws: every overlay but the texts still waiting for their words. */
export const exportedOverlays = (overlays) => overlays.filter((overlay) => !isEmptyText(overlay));

/** A new text in the middle of what is shown, still empty. `at` is a photo point. */
export function createTextOverlay(id, at, patch = {}) {
  return normalizeOverlay({
    id,
    type: "text",
    x: at.x,
    y: at.y,
    size: DEFAULT_TEXT_SIZE,
    rotation: 0,
    text: "",
    fontFamily: DEFAULT_FONT_FAMILY,
    fontStyle: "bold",
    align: "center",
    fill: "#ffffff",
    lineHeight: TEXT_LINE_HEIGHT,
    letterSpacing: 0,
    bgColor: "",
    strokeWidth: 8,
    strokeColor: "#2b2622",
    ...patch,
  });
}

/**
 * A ready-made look (constants/textStyle.js, written in 切圖's canvas pixels)
 * as a patch for a text here. `baseSize` is the size a new text gets on this
 * photo; the look's size is read against 切圖's starting font size, and its
 * spacing and outline against its own font size, so it comes out with the
 * same proportions.
 */
export function presetPatch(style, baseSize = DEFAULT_TEXT_SIZE) {
  const { fontSize, letterSpacing, strokeWidth, ...rest } = style;
  const patch = { ...rest };
  const perFont = (value) => Math.round((value * 100) / (fontSize || TEXT_BASE_FONT_SIZE));
  if (fontSize) patch.size = tidy(clamp((baseSize * fontSize) / TEXT_BASE_FONT_SIZE, TEXT_SIZE_MIN, TEXT_SIZE_MAX));
  if (letterSpacing !== undefined) patch.letterSpacing = clamp(perFont(letterSpacing), TEXT_LETTER_SPACING.min, TEXT_LETTER_SPACING.max);
  if (strokeWidth !== undefined) patch.strokeWidth = clamp(perFont(strokeWidth), 0, MAX_TEXT_STROKE);
  return patch;
}

/** A new sticker. `sticker` is an entry of a pack (see src/stickers/README.md). */
export function createStickerOverlay(id, at, packId, sticker, patch = {}) {
  return normalizeOverlay({
    id,
    type: "sticker",
    x: at.x,
    y: at.y,
    size: DEFAULT_STICKER_SIZE,
    rotation: 0,
    packId,
    stickerId: sticker.id,
    ratio: sticker.viewBox[0] / sticker.viewBox[1],
    fill: sticker.color,
    opacity: 1,
    ...patch,
  });
}

// ---- Photo units ↔ a drawing surface --------------------------------------
//
// A matrix here is [a, b, c, d, e, f], the order canvas setTransform takes:
//   sx = a·x + c·y + e,  sy = b·x + d·y + f.

export const applyMatrix = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export function invertMatrix(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return [1, 0, 0, 1, 0, 0];
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

/**
 * Surface pixels → photo units. `uvMatrix` (3x3, column-major, optional) is
 * the crop's map from what is shown to the whole photo (cropMath.cropView),
 * `aspect` the photo's width / height, and width × height the surface: the
 * preview's box on screen, or the exported image.
 */
export function surfaceToPhoto(uvMatrix, aspect, width, height) {
  const m = uvMatrix || [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return [(aspect * m[0]) / width, m[1] / width, (aspect * m[3]) / height, m[4] / height, aspect * m[6], m[7]];
}

/** Photo units → surface pixels: where an overlay lands in the picture as it is shown. */
export function photoToSurface(uvMatrix, aspect, width, height) {
  return invertMatrix(surfaceToPhoto(uvMatrix, aspect, width, height));
}

/** How many surface pixels one photo unit covers. */
export const matrixScale = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
/** True when the surface shows the photo mirrored. */
export const isMirrored = (m) => m[0] * m[3] - m[1] * m[2] < 0;

// ---- Boxes and hits ---------------------------------------------------------

// What a reader sees as one character: an emoji made of several code points
// stays whole when letters are set apart.
const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
export const splitCharacters = (line) => (segmenter ? Array.from(segmenter.segment(line), (part) => part.segment) : Array.from(line));

/**
 * Lines of a text and its box, in font sizes (1 = the font size).
 * measure(string) gives a string's width in font sizes. `lineHeight` is the
 * pitch from one line to the next and `spacing` the room added between
 * characters. With spacing every line also lists its characters and where
 * each starts from the line's left end (`glyphs`), since they are then drawn
 * one by one (as 切圖 does); without it a line is drawn whole and `glyphs` is null.
 */
export function textLayout(overlay, measure) {
  const lineHeight = Number(overlay.lineHeight) > 0 ? Number(overlay.lineHeight) : TEXT_LINE_HEIGHT;
  const spacing = (Number(overlay.letterSpacing) || 0) / 100;
  const lines = String(overlay.text ?? "").split("\n");
  const width = (string) => Math.max(0, Number(measure(string)) || 0);
  const glyphs = spacing
    ? lines.map((line) => {
        let x = 0;
        return splitCharacters(line).map((char) => {
          const glyph = { char, x };
          x += width(char) + spacing;
          return glyph;
        });
      })
    : null;
  const widths = lines.map((line, i) => {
    if (!line) return 0;
    if (!glyphs) return width(line);
    const last = glyphs[i][glyphs[i].length - 1];
    // No room after the last character: a centred line stays centred.
    return Math.max(0, last.x + width(last.char));
  });
  return { lines, widths, glyphs, width: Math.max(0, ...widths), height: lines.length * lineHeight, lineHeight, spacing };
}

/** Width and height of an overlay in photo units. `layout`: textLayout's result, for a text. */
export function overlayBox(overlay, layout) {
  if (overlay.type === "sticker") {
    const ratio = overlay.ratio || 1;
    return ratio >= 1 ? { width: overlay.size, height: overlay.size / ratio } : { width: overlay.size * ratio, height: overlay.size };
  }
  // The outline reaches half its width past the letters on each side; the
  // plate, when there is one, reaches further than any outline.
  const around = Math.max((overlay.strokeWidth || 0) / 100, overlay.bgColor ? TEXT_PLATE_PAD * 2 : 0);
  return {
    // An empty text still has a box, so it can be picked up and deleted.
    width: (Math.max(layout?.width || 0, 0.5) + around) * overlay.size,
    height: ((layout?.height || TEXT_LINE_HEIGHT) + around) * overlay.size,
  };
}

/** A photo point in an overlay's own frame: centred on it, turned with it. */
export function toLocal(overlay, point) {
  const angle = (-overlay.rotation * Math.PI) / 180;
  const dx = point.x - overlay.x;
  const dy = point.y - overlay.y;
  return { x: dx * Math.cos(angle) - dy * Math.sin(angle), y: dx * Math.sin(angle) + dy * Math.cos(angle) };
}

/**
 * The id of the topmost overlay under a photo point, or null. `boxOf(overlay)`
 * gives its box; `slack` (photo units) widens every box so a small one can
 * still be touched.
 */
export function hitTest(overlays, boxOf, point, slack = 0) {
  for (let i = overlays.length - 1; i >= 0; i -= 1) {
    const overlay = overlays[i];
    const box = boxOf(overlay);
    const local = toLocal(overlay, point);
    if (Math.abs(local.x) <= box.width / 2 + slack && Math.abs(local.y) <= box.height / 2 + slack) return overlay.id;
  }
  return null;
}

// ---- Editing ----------------------------------------------------------------

export const replaceOverlay = (overlays, id, patch) => overlays.map((item) => (item.id === id ? { ...item, ...patch } : item));
export const removeOverlay = (overlays, id) => overlays.filter((item) => item.id !== id);

/**
 * Moves an overlay by a drag measured on the surface (pixels). `toPhoto` is
 * surfaceToPhoto's matrix; the centre stays on the photo.
 */
export function moveOverlay(overlay, dx, dy, toPhoto, aspect) {
  const px = toPhoto[0] * dx + toPhoto[2] * dy;
  const py = toPhoto[1] * dx + toPhoto[3] * dy;
  return { ...overlay, x: tidy(clamp(overlay.x + px, 0, aspect)), y: tidy(clamp(overlay.y + py, 0, 1)) };
}

/**
 * The corner handle: dragging it away from the centre enlarges the overlay,
 * dragging it around the centre turns it. All three points are on the surface.
 * `mirrored`: the surface shows the photo mirrored, so a turn seen clockwise
 * is anticlockwise on the photo.
 */
export function transformOverlay(overlay, centre, from, to, mirrored = false) {
  const ax = from.x - centre.x;
  const ay = from.y - centre.y;
  const bx = to.x - centre.x;
  const by = to.y - centre.y;
  const before = Math.hypot(ax, ay);
  const after = Math.hypot(bx, by);
  if (!(before > 0) || !(after > 0)) return overlay;
  const [min, max] = sizeLimits(overlay.type);
  const turn = ((Math.atan2(by, bx) - Math.atan2(ay, ax)) * 180) / Math.PI;
  return {
    ...overlay,
    size: tidy(clamp((overlay.size * after) / before, min, max)),
    rotation: normalizeAngle(overlay.rotation + (mirrored ? -turn : turn)),
  };
}

/**
 * How the selection box sits on the surface: its centre, its size in pixels
 * and the unit matrix (a, b, c, d) that turns it, and flips it when the
 * overlay shows mirrored. `toSurface` is photoToSurface's matrix.
 */
export function boxOnSurface(overlay, box, toSurface) {
  const [cx, cy] = applyMatrix(toSurface, overlay.x, overlay.y);
  const scale = matrixScale(toSurface) || 1;
  const angle = (overlay.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // A flipped overlay's own left is the photo's right; following it keeps the
  // handles on the corners where the overlay reads the right way round.
  const side = overlay.flip ? -scale : scale;
  return {
    cx,
    cy,
    width: box.width * scale,
    height: box.height * scale,
    matrix: [
      (toSurface[0] * cos + toSurface[2] * sin) / side,
      (toSurface[1] * cos + toSurface[3] * sin) / side,
      (-toSurface[0] * sin + toSurface[2] * cos) / scale,
      (-toSurface[1] * sin + toSurface[3] * cos) / scale,
    ],
  };
}

/**
 * Where a new overlay goes so that it shows upright, the right way round and
 * a sensible size in the picture as it is shown now. `toPhoto` is
 * surfaceToPhoto's matrix, `centre` the surface point to put it on and
 * `frame` the size of the surface. Returns { x, y, rotation, flip, scale }:
 * multiply a default size by `scale`.
 */
export function placement(toPhoto, centre, frame, aspect) {
  const [x, y] = applyMatrix(toPhoto, centre.x, centre.y);
  const flip = isMirrored(toPhoto);
  const sign = flip ? -1 : 1;
  return {
    x: clamp(x, 0, aspect),
    y: clamp(y, 0, 1),
    rotation: normalizeAngle((Math.atan2(sign * toPhoto[1], sign * toPhoto[0]) * 180) / Math.PI),
    flip,
    // The shorter side of what is shown, in photo units.
    scale: Math.min(frame.width, frame.height) * matrixScale(toPhoto),
  };
}

/** A second tap this soon after a 刪除 is the same double tap, in milliseconds. */
export const ECHO_TAP_MS = 400;

/**
 * Whether a tap at `now` is the second half of a double tap that began on
 * 刪除 at `removedAt` (0 when nothing was removed). Deleting moves what is
 * under the finger, so that second tap would land on 加文字 or a sticker and
 * add one nobody asked for.
 */
export function isEchoTap(removedAt, now) {
  return removedAt > 0 && now >= removedAt && now - removedAt < ECHO_TAP_MS;
}

/** A short name for the list of what is on the photo. */
export function overlayLabel(overlay, stickerName) {
  if (overlay.type === "sticker") return stickerName || "貼紙";
  const text = overlay.text.replace(/\s+/g, " ").trim();
  if (!text) return "新文字";
  const chars = [...text];
  return chars.length > 8 ? `${chars.slice(0, 8).join("")}…` : text;
}
