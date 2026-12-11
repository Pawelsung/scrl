// Brightness, contrast, saturation and warmth for photos, applied to pixels
// directly. Canvas `filter` is not dependable on iOS Safari, so this does not
// use it.

export const NEUTRAL_ADJUST = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };

export const ADJUST_PRESETS = [
  { id: "none", label: "原圖", adjust: NEUTRAL_ADJUST },
  { id: "vivid", label: "鮮明", adjust: { brightness: 4, contrast: 18, saturation: 28, warmth: 0 } },
  { id: "warm", label: "暖陽", adjust: { brightness: 6, contrast: 8, saturation: 10, warmth: 30 } },
  { id: "cool", label: "冷調", adjust: { brightness: 0, contrast: 10, saturation: -8, warmth: -30 } },
  { id: "mono", label: "黑白", adjust: { brightness: 0, contrast: 16, saturation: -100, warmth: 0 } },
  { id: "fade", label: "褪色", adjust: { brightness: 12, contrast: -22, saturation: -25, warmth: 8 } },
];

const FIELDS = ["brightness", "contrast", "saturation", "warmth"];
const clampField = (value) => Math.max(-100, Math.min(100, Math.round(Number(value) || 0)));

export function normalizeAdjust(adjust) {
  const result = {};
  for (const field of FIELDS) result[field] = clampField(adjust?.[field]);
  return result;
}

/** Empty string when nothing would change, so callers can skip the work. */
export function adjustKey(adjust) {
  if (!adjust) return "";
  const clean = normalizeAdjust(adjust);
  return FIELDS.every((field) => clean[field] === 0) ? "" : FIELDS.map((field) => clean[field]).join(",");
}

/** Mutates RGBA pixel data in place. */
export function applyAdjustToPixels(data, adjust) {
  const { brightness, contrast, saturation, warmth } = normalizeAdjust(adjust);
  const offset = brightness * 0.9;
  const c = contrast * 1.2;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i += 1) lut[i] = factor * (i + offset - 128) + 128;
  const sat = 1 + saturation / 100;
  const warm = warmth * 0.35;
  const needsColour = saturation !== 0 || warmth !== 0;
  for (let i = 0; i < data.length; i += 4) {
    let r = lut[data[i]];
    let g = lut[data[i + 1]];
    let b = lut[data[i + 2]];
    if (needsColour) {
      const grey = 0.299 * r + 0.587 * g + 0.114 * b;
      r = grey + (r - grey) * sat + warm;
      g = grey + (g - grey) * sat;
      b = grey + (b - grey) * sat - warm;
    }
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
  return data;
}

// One processed copy per source image: changing a slider replaces it.
const cache = new WeakMap();

/** Returns a canvas with the adjustment baked in, or the source if neutral. */
export function getAdjustedSource(source, adjust) {
  const key = adjustKey(adjust);
  if (!source || !key) return source;
  const cached = cache.get(source);
  if (cached?.key === key) return cached.canvas;
  const width = source.naturalWidth || source.width;
  const height = source.naturalHeight || source.height;
  if (!(width > 0 && height > 0)) return source;
  try {
    // A new canvas each time so image nodes see a changed prop and redraw.
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(source, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    applyAdjustToPixels(pixels.data, adjust);
    ctx.putImageData(pixels, 0, 0);
    cache.set(source, { key, canvas });
    return canvas;
  } catch {
    return source;
  }
}
