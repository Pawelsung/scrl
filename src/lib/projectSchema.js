// Validation for project data coming from outside the running app: imported
// JSON files and restored drafts. Anything that is not plainly ours is dropped
// so a malformed or hostile file cannot reach Konva or the export canvas.

import { isValidPackId, isValidStickerId } from "../stickers/index.js";
import { RATIOS, STICKERS, TEMPLATES, DEFAULT_CANVAS_COLOR, DEFAULT_CANVAS_COLOR_2 } from "../constants/editor.js";

export const MAX_PROJECT_FILE_BYTES = 300 * 1024 * 1024;

// Drafts saved before the warm theme still carry the old cool-grey default.
// It was never a deliberate choice, so it follows the default to the new one.
function upgradeLegacyDefault(color, legacy, current) {
  return typeof color === "string" && color.toLowerCase() === legacy ? current : color;
}

const MIN_SLIDES = 2;
const MAX_SLIDES = 10;
const MAX_ITEMS = 500;
const MAX_TEXT_LENGTH = 5000;
const ELEMENT_TYPES = new Set(["image", "text", "sticker", "frameRect"]);
const BACKGROUND_MODES = new Set(["solid", "gradient"]);
const TEMPLATE_IDS = new Set(TEMPLATES.map((template) => template.id));
const STICKER_TYPES = new Set(STICKERS.map((sticker) => sticker.type));
const LAYER_KINDS = new Set(["element", "slot"]);
const MAX_COORDINATE = 100000;
const MAX_SIZE = 20000;
// Numeric fields are clamped to what the editor itself can produce, so a
// damaged file cannot hand Konva a zero-sized frame or a million-pixel font.
const NUMBER_RANGES = {
  x: [-MAX_COORDINATE, MAX_COORDINATE],
  y: [-MAX_COORDINATE, MAX_COORDINATE],
  width: [1, MAX_SIZE],
  height: [1, MAX_SIZE],
  fontSize: [4, 2000],
  opacity: [0, 1],
  imageZoom: [1, 3],
  imageOffsetX: [-MAX_SIZE, MAX_SIZE],
  imageOffsetY: [-MAX_SIZE, MAX_SIZE],
  radius: [0, MAX_SIZE],
  cornerRadius: [0, MAX_SIZE],
  strokeWidth: [0, 200],
  borderWidth: [0, 200],
  shadowBlur: [0, 200],
};
// Only inline raster images: remote URLs would leak requests and taint the export canvas.
const SAFE_IMAGE_SRC = /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;
const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;
const SAFE_ID = /^[\w:.-]{1,120}$/;

export class ProjectValidationError extends Error {}

const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const isSafeImageSrc = (value) => typeof value === "string" && SAFE_IMAGE_SRC.test(value);
const isSafeId = (value) => typeof value === "string" && SAFE_ID.test(value);

// Recursively keep only JSON-safe primitives: finite numbers, bounded strings, booleans.
function sanitizeValue(value, depth = 0) {
  if (depth > 6) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") return value.length <= MAX_TEXT_LENGTH ? value : value.slice(0, MAX_TEXT_LENGTH);
  if (typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ITEMS).map((item) => sanitizeValue(item, depth + 1)).filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const clean = sanitizeValue(item, depth + 1);
      if (clean !== undefined) result[key] = clean;
    }
    return result;
  }
  return undefined;
}

// Clamps known numeric fields in place and drops ones that are not numbers.
function clampNumbers(clean) {
  for (const [key, [min, max]] of Object.entries(NUMBER_RANGES)) {
    if (!(key in clean)) continue;
    if (typeof clean[key] !== "number") delete clean[key];
    else clean[key] = Math.min(max, Math.max(min, clean[key]));
  }
  for (const key of ["rotation", "imageRotation"]) {
    if (key in clean) clean[key] = typeof clean[key] === "number" ? clean[key] % 360 : 0;
  }
  return clean;
}

function sanitizeImage(image) {
  if (!isPlainObject(image) || !isSafeId(image.id) || !isSafeImageSrc(image.src)) return null;
  const width = Number(image.width);
  const height = Number(image.height);
  if (!(width > 0 && height > 0 && width <= 20000 && height <= 20000)) return null;
  return {
    id: image.id,
    name: typeof image.name === "string" ? image.name.slice(0, 200) : "image",
    src: image.src,
    thumbSrc: isSafeImageSrc(image.thumbSrc) ? image.thumbSrc : image.src,
    width,
    height,
    mediaType: "image",
  };
}

function sanitizeElement(element, assetIds) {
  if (!isPlainObject(element) || !isSafeId(element.id) || !ELEMENT_TYPES.has(element.type)) return null;
  // The photo is validated on its own: the generic string limit would cut it short.
  const { src, ...rest } = element;
  const clean = sanitizeValue(rest);
  // Missing coordinates would reach Konva as NaN.
  if (typeof clean.x !== "number" || typeof clean.y !== "number") return null;
  // Everything but text is drawn from an explicit box; checked before clamping
  // so a zero or negative size is dropped instead of becoming a 1px object.
  if (clean.type !== "text" && !(clean.width > 0 && clean.height > 0)) return null;
  clampNumbers(clean);
  if (isSafeImageSrc(src)) clean.src = src;
  if (clean.sourceAssetId && !assetIds.has(clean.sourceAssetId)) delete clean.sourceAssetId;
  if (clean.type === "image" && !clean.src && !clean.sourceAssetId) return null;
  if (clean.type === "sticker") {
    // A pack sticker is kept whenever its ids are well formed, even if this
    // build does not know the pack or sticker: it then shows as a placeholder
    // instead of vanishing, and comes back once the artwork is available.
    if (clean.stickerType === "pack") {
      if (!isValidPackId(clean.packId) || !isValidStickerId(clean.stickerId)) return null;
    } else if (!STICKER_TYPES.has(clean.stickerType)) {
      return null;
    }
  }
  if (clean.type === "text" && typeof clean.fontSize !== "number") clean.fontSize = 40;
  return clean;
}

function sanitizeSlot(slot, assetIds) {
  if (!isPlainObject(slot) || !isSafeId(slot.id)) return null;
  const { imageSrc, ...rest } = slot;
  const clean = sanitizeValue(rest);
  if (typeof clean.x !== "number" || typeof clean.y !== "number") return null;
  if (!(clean.width > 0 && clean.height > 0)) return null;
  clampNumbers(clean);
  if (isSafeImageSrc(imageSrc)) clean.imageSrc = imageSrc;
  if (clean.imageAssetId && !assetIds.has(clean.imageAssetId)) delete clean.imageAssetId;
  return clean;
}

// Two items sharing an id would collide as React keys and confuse selection.
function uniqueById(items, seen) {
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function sanitizeLayerOrder(layerOrder) {
  if (!Array.isArray(layerOrder)) return [];
  return layerOrder
    .slice(0, MAX_ITEMS * 2)
    .filter((entry) => isPlainObject(entry) && LAYER_KINDS.has(entry.kind) && isSafeId(entry.id))
    .map((entry) => ({ kind: entry.kind, id: entry.id }));
}

function sanitizeColor(value, fallback) {
  return typeof value === "string" && HEX_COLOR.test(value) ? value : fallback;
}

// Returns a project snapshot safe to hand to applySnapshot. When `images` is
// omitted from the input (history snapshots) it is omitted from the output too.
export function sanitizeProject(data) {
  if (!isPlainObject(data)) throw new ProjectValidationError("檔案內容不是 scrl 作品檔");
  const hasImages = Array.isArray(data.images);
  const images = hasImages ? data.images.slice(0, MAX_ITEMS).map(sanitizeImage).filter(Boolean) : undefined;
  const assetIds = new Set((images || []).map((image) => image.id));
  const seenIds = new Set();
  const elements = Array.isArray(data.elements)
    ? uniqueById(data.elements.slice(0, MAX_ITEMS).map((item) => sanitizeElement(item, assetIds)).filter(Boolean), seenIds)
    : [];
  const templateSlots = Array.isArray(data.templateSlots)
    ? uniqueById(data.templateSlots.slice(0, MAX_ITEMS).map((slot) => sanitizeSlot(slot, assetIds)).filter(Boolean), seenIds)
    : [];
  const slides = Math.round(Number(data.slides));

  return {
    slides: slides >= MIN_SLIDES && slides <= MAX_SLIDES ? slides : 3,
    ratioKey: Object.hasOwn(RATIOS, data.ratioKey) ? data.ratioKey : "4:5",
    backgroundMode: BACKGROUND_MODES.has(data.backgroundMode) ? data.backgroundMode : "solid",
    bgPrimary: upgradeLegacyDefault(sanitizeColor(data.bgPrimary, DEFAULT_CANVAS_COLOR), "#d9dde3", DEFAULT_CANVAS_COLOR),
    bgSecondary: upgradeLegacyDefault(sanitizeColor(data.bgSecondary, DEFAULT_CANVAS_COLOR_2), "#eef0f3", DEFAULT_CANVAS_COLOR_2),
    ...(hasImages ? { images } : {}),
    elements,
    templateSlots,
    layerOrder: sanitizeLayerOrder(data.layerOrder),
    templateId: TEMPLATE_IDS.has(data.templateId) ? data.templateId : "blank",
  };
}
