// Loading a photo for retouching: one copy at working size for the export and
// a smaller one for the live preview.
import { loadImageFile } from "../../lib/editorUtils.js";
import { IOS_MAX_CANVAS_PIXELS } from "../../lib/canvasLimits.js";

export const MAX_WORKING_SIDE = 4096;
export const MAX_WORKING_PIXELS = IOS_MAX_CANVAS_PIXELS;
export const PREVIEW_SIDE = 1600;

/**
 * The largest size with the same shape that fits both a longest-side limit
 * and a pixel-count limit. Never enlarges.
 */
export function fitWithin(width, height, maxSide = MAX_WORKING_SIDE, maxPixels = MAX_WORKING_PIXELS) {
  if (!(width > 0 && height > 0)) return { width: 0, height: 0, scale: 0 };
  const bySide = maxSide / Math.max(width, height);
  const byPixels = Math.sqrt(maxPixels / (width * height));
  const scale = Math.min(1, bySide, byPixels);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

/** A canvas holding `source` resized to exactly width × height. */
export function resizeToCanvas(source, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

/**
 * Decodes a photo file (EXIF rotation applied) into
 *   full     what the export is rendered from, at most MAX_WORKING_SIDE long
 *   preview  what the live canvas is rendered from, at most PREVIEW_SIDE long
 * `original` is the file's own pixel size, so the page can say when the
 * export will be smaller than the file. `maxTextureSize` is the engine's.
 */
export async function loadPhoto(file, maxTextureSize = MAX_WORKING_SIDE) {
  const decoded = await loadImageFile(file);
  const original = { width: decoded.naturalWidth || decoded.width, height: decoded.naturalHeight || decoded.height };
  if (!(original.width > 0 && original.height > 0)) throw new Error("Photo has no pixels");

  const fullSize = fitWithin(original.width, original.height, Math.min(MAX_WORKING_SIDE, maxTextureSize));
  const untouched = fullSize.width === original.width && fullSize.height === original.height;
  let fullSource;
  try {
    fullSource = untouched ? decoded : resizeToCanvas(decoded, fullSize.width, fullSize.height);
  } finally {
    if (!untouched) decoded.close?.();
  }

  const previewSize = fitWithin(fullSize.width, fullSize.height, PREVIEW_SIDE);
  const previewIsFull = previewSize.width === fullSize.width && previewSize.height === fullSize.height;
  const previewSource = previewIsFull ? fullSource : resizeToCanvas(fullSource, previewSize.width, previewSize.height);

  return {
    name: file.name || "photo",
    type: file.type || "",
    original,
    full: { source: fullSource, width: fullSize.width, height: fullSize.height },
    preview: { source: previewSource, width: previewSize.width, height: previewSize.height },
  };
}

/** Frees the decoded bitmaps of a photo that is being replaced. */
export function releasePhoto(photo) {
  releaseSource(photo?.full?.source);
  if (photo?.preview?.source !== photo?.full?.source) releaseSource(photo?.preview?.source);
}

// Bitmaps have close(); a canvas gives its memory back when sized to nothing,
// which iOS Safari needs long before its garbage collector gets there.
function releaseSource(source) {
  if (!source) return;
  if (typeof source.close === "function") source.close();
  else if ("width" in source && "getContext" in source) {
    source.width = 0;
    source.height = 0;
  }
}
