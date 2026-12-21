// The colour stage in plain JavaScript. The fragment shader in shaders.js is a
// line-for-line copy of this file; tests run against this one, and a browser
// check compares the shader's pixels with it. Change both together.
//
// Everything works on channel values in 0..255, the way imageAdjust.js does,
// so that the four shared sliders give the same pixels in both tools.
import { resolveFilter } from "./filters.js";
import { normalizeParams } from "./params.js";

export const TINT_GAIN = 30;
export const FADE_LIFT = 38;
export const FADE_DIM = 10;
export const TONE_GAIN = 115;
export const VIGNETTE_GAIN = 0.6;
export const VIGNETTE_INNER = 0.35;
export const SHARPEN_GAIN = 0.55;

const round8 = (v) => Math.floor(Math.min(255, Math.max(0, v)) + 0.5);
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Brightness, contrast, saturation, warmth: imageAdjust.js's formula. */
export function applyBasic(rgb, basic) {
  const offset = basic.brightness * 0.9;
  const c = basic.contrast * 1.2;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  let r = round8(factor * (rgb[0] + offset - 128) + 128);
  let g = round8(factor * (rgb[1] + offset - 128) + 128);
  let b = round8(factor * (rgb[2] + offset - 128) + 128);
  const sat = 1 + basic.saturation / 100;
  const warm = basic.warmth * 0.35;
  const grey = luma(r, g, b);
  r = grey + (r - grey) * sat + warm;
  g = grey + (g - grey) * sat;
  b = grey + (b - grey) * sat - warm;
  return [round8(r), round8(g), round8(b)];
}

/** Lifts blacks and dims whites a little, then tints shadows and highlights. */
export function applyFilterLook(rgb, look) {
  const out = [0, 0, 0];
  const l = luma(rgb[0], rgb[1], rgb[2]) / 255;
  const ws = (1 - l) * (1 - l);
  const wh = l * l;
  for (let i = 0; i < 3; i += 1) {
    const n = rgb[i] / 255;
    let v = rgb[i] + look.fade * (FADE_LIFT * (1 - n) * (1 - n) - FADE_DIM * n * n);
    v += TINT_GAIN * (look.tintShadows[i] * ws + look.tintHighlights[i] * wh);
    out[i] = v;
  }
  return out;
}

/** Highlights and shadows: a luminance-weighted offset, equal on all channels. */
export function applyTone(rgb, highlights, shadows) {
  const l = luma(rgb[0], rgb[1], rgb[2]) / 255;
  const ws = (1 - l) * (1 - l) * smoothstep(0, 0.12, l);
  const wh = l * l * smoothstep(1, 0.88, l);
  const delta = TONE_GAIN * ((shadows / 100) * ws + (highlights / 100) * wh);
  return [rgb[0] + delta, rgb[1] + delta, rgb[2] + delta];
}

/** How much a pixel is darkened (or lifted) by the vignette. u, v in 0..1. */
export function vignetteFactor(u, v, vignette) {
  const dx = (u - 0.5) * 2;
  const dy = (v - 0.5) * 2;
  const d = Math.sqrt(dx * dx + dy * dy) / Math.SQRT2;
  return 1 - (vignette / 100) * VIGNETTE_GAIN * smoothstep(VIGNETTE_INNER, 1, d);
}

/**
 * Unsharp mask from the four neighbours. `neighbours` is the sum of the
 * up/down/left/right pixels, one value per channel.
 */
export function applySharpen(rgb, neighbours, sharpen) {
  const k = (sharpen / 100) * SHARPEN_GAIN;
  return [
    rgb[0] + k * (4 * rgb[0] - neighbours[0]),
    rgb[1] + k * (4 * rgb[1] - neighbours[1]),
    rgb[2] + k * (4 * rgb[2] - neighbours[2]),
  ];
}

/**
 * One pixel through the whole colour stage. `at` is the pixel's position in
 * the output (0..1) and `neighbours` the sum of its four neighbours; both can
 * be left out when vignette and sharpen are zero.
 */
export function colorPixel(rgb, params, at = [0.5, 0.5], neighbours = null) {
  const clean = normalizeParams(params);
  const { adjust } = clean;
  let c = [rgb[0], rgb[1], rgb[2]];
  if (adjust.sharpen !== 0 && neighbours) c = applySharpen(c, neighbours, adjust.sharpen);
  const look = resolveFilter(clean.filter);
  if (look) {
    c = applyBasic(c, look.basic);
    c = applyFilterLook(c, look);
  }
  c = applyBasic(c, adjust);
  c = applyTone(c, adjust.highlights, adjust.shadows);
  const vig = vignetteFactor(at[0], at[1], adjust.vignette);
  return [round8(c[0] * vig), round8(c[1] * vig), round8(c[2] * vig)];
}
