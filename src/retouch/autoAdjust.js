// "智能優化": reads a photo's statistics and proposes values for six of the
// adjust sliders. It adds no pipeline stage of its own; the numbers it returns
// are ordinary slider values, so the formulas here mirror engine/colorMath.js
// (applyBasic, then applyTone). Change them together.
//
// Everything is deliberately conservative: each slider has a cap, each
// measurement a dead band, and a photo that already looks normal gets zeros.

export const AUTO_FIELDS = ["brightness", "contrast", "saturation", "warmth", "highlights", "shadows"];
export const AUTO_ZERO = Object.freeze(Object.fromEntries(AUTO_FIELDS.map((id) => [id, 0])));

/** The largest absolute value each slider may be set to. */
export const AUTO_LIMITS = Object.freeze({
  brightness: 35,
  contrast: 35,
  saturation: 18, // muted scenes (grey clothes, concrete) are not a fault to correct
  warmth: 30,
  highlights: 35,
  shadows: 40,
});
// Cooling a warm photo is capped lower: warm light is usually the mood.
export const AUTO_COOL_LIMIT = 15;

/** Longest side of the copy the statistics are taken from. */
export const ANALYSIS_SIDE = 256;

// Slider units to pixel values, as in colorMath.js.
const BRIGHTNESS_STEP = 0.9;
const CONTRAST_STEP = 1.2;
const WARMTH_STEP = 0.35;
const TONE_GAIN = 115;

// Below this spread of luminance (1st to 99th percentile) the picture is one
// flat colour and there is nothing to measure.
const FLAT_RANGE = 16;
// Contrast: spreads narrower than RANGE_OK are stretched towards RANGE_TARGET.
const RANGE_TARGET = 190;
const RANGE_OK = 170;
const CONTRAST_STRENGTH = 0.7;
// Exposure: medians further than MEDIAN_DEAD from MEDIAN_TARGET are moved
// most of the way back, by at most MAX_SHIFT levels.
const MEDIAN_TARGET = 120;
const MEDIAN_DEAD = 18;
const EXPOSURE_STRENGTH = 0.8;
const MAX_SHIFT = 45;
// A dark photo that still has bright highlights is a night or low-key scene,
// not an underexposed one, and gets much less lift. Likewise for bright
// photos with real blacks.
const SCENE_DAMP = 0.75;
// The brightness offset moves every pixel alike. It may not push the 99th
// percentile above WHITE_CEILING or the 1st below BLACK_FLOOR (clipping), nor
// lift the 1st above BLACK_KEEP or drop the 99th below WHITE_KEEP (blacks
// turning grey, whites turning dull). What it cannot do is left to the
// shadows / highlights sliders.
const WHITE_CEILING = 250;
const BLACK_FLOOR = 5;
const BLACK_KEEP = 16;
const WHITE_KEEP = 236;
// Colour cast: measured on near-neutral, mid-tone pixels only, so that a blue
// sky or a red wall is not mistaken for a cast.
const NEUTRAL_CHROMA = 80;
const NEUTRAL_LUMA_MIN = 20;
const NEUTRAL_LUMA_MAX = 235;
const NEUTRAL_SHARE = 0.15;
const CAST_DEAD = 6;
const WARM_STRENGTH = 0.6;
const COOL_STRENGTH = 0.3;
// Saturation: mean chroma (max - min channel) below CHROMA_OK is raised
// towards it; below CHROMA_GREY the photo is black and white and left alone;
// above CHROMA_LOUD it is toned down a little. A dark picture has little
// chroma without being washed out, so CHROMA_OK is scaled down with the
// median the photo ends up at.
const CHROMA_GREY = 5;
const CHROMA_OK = 40;
const CHROMA_LOUD = 150;
const SATURATION_STRENGTH = 0.7;
// Values this small are not worth an undo step.
const SNAP = 2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Shrinks a value towards zero by `dead`, so small deviations become none. */
const beyond = (value, dead) => Math.sign(value) * Math.max(0, Math.abs(value) - dead);

/** The contrast slope colorMath.js gives a slider value, and its inverse. */
export function contrastFactor(contrast) {
  const c = contrast * CONTRAST_STEP;
  return (259 * (c + 255)) / (255 * (259 - c));
}
function contrastForFactor(factor) {
  return (255 * 259 * (factor - 1)) / (259 + 255 * factor) / CONTRAST_STEP;
}

function percentile(histogram, total, share) {
  const wanted = share * (total - 1);
  let seen = 0;
  for (let i = 0; i < 256; i += 1) {
    seen += histogram[i];
    if (seen > wanted) return i;
  }
  return 255;
}

/**
 * Slider values that bring a photo's exposure, contrast, saturation and
 * white balance towards normal.
 *
 * @param {ArrayLike<number>} data RGBA pixels, 0..255, row after row
 * @param {number} width
 * @param {number} height
 * @returns {{brightness:number, contrast:number, saturation:number, warmth:number, highlights:number, shadows:number}}
 *   integers inside each slider's range; all zero when nothing should change
 */
export function autoAdjust(data, width, height) {
  const zero = { ...AUTO_ZERO };
  const count = Math.min(Math.floor(width) * Math.floor(height), Math.floor((data?.length || 0) / 4));
  if (!(count > 0)) return zero;

  const histogram = new Uint32Array(256);
  let total = 0;
  let chromaSum = 0;
  let neutral = 0;
  let neutralCast = 0;
  for (let i = 0, end = count * 4; i < end; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    histogram[Math.min(255, Math.round(l))] += 1;
    total += 1;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    chromaSum += chroma;
    if (chroma < NEUTRAL_CHROMA && l >= NEUTRAL_LUMA_MIN && l <= NEUTRAL_LUMA_MAX) {
      neutral += 1;
      neutralCast += r - b;
    }
  }
  if (total === 0) return zero;

  const p1 = percentile(histogram, total, 0.01);
  const p50 = percentile(histogram, total, 0.5);
  const p99 = percentile(histogram, total, 0.99);
  const range = p99 - p1;
  if (range < FLAT_RANGE) return zero;

  // Contrast first: its slope is needed to plan everything after it.
  let contrast = 0;
  if (range < RANGE_OK) {
    const wanted = 1 + CONTRAST_STRENGTH * (RANGE_TARGET / range - 1);
    contrast = clamp(Math.round(contrastForFactor(wanted)), 0, AUTO_LIMITS.contrast);
    if (contrast <= SNAP) contrast = 0;
  }
  const factor = contrastFactor(contrast);

  // Exposure. `shift` is how far the median should move.
  const off = beyond(MEDIAN_TARGET - p50, MEDIAN_DEAD);
  let shift = EXPOSURE_STRENGTH * off;
  if (shift > 0) shift *= 1 - SCENE_DAMP * smoothstep(170, 235, p99);
  if (shift < 0) shift *= 1 - SCENE_DAMP * smoothstep(85, 20, p1);
  shift = clamp(shift, -MAX_SHIFT, MAX_SHIFT);

  // Contrast pivots on 128, which moves the median by itself; the brightness
  // offset (applied before the slope) both undoes that and adds the shift.
  const wantedMedian = p50 + shift;
  let offset = (wantedMedian - 128) / factor + 128 - p50;
  const offsetFor = (from, to) => (to - 128) / factor + 128 - from;
  const maxOffset = Math.max(0, Math.min(offsetFor(p99, WHITE_CEILING), offsetFor(p1, BLACK_KEEP)));
  const minOffset = Math.min(0, Math.max(offsetFor(p1, BLACK_FLOOR), offsetFor(p99, WHITE_KEEP)));
  offset = clamp(offset, minOffset, maxOffset);
  let brightness = clamp(Math.round(offset / BRIGHTNESS_STEP), -AUTO_LIMITS.brightness, AUTO_LIMITS.brightness);
  if (Math.abs(brightness) <= SNAP) brightness = 0;

  // Whatever the offset could not do is left to the tone sliders, which bend
  // the dark or bright end without clipping the other.
  const median = factor * (p50 + brightness * BRIGHTNESS_STEP - 128) + 128;
  const rest = wantedMedian - median;
  let shadows = 0;
  let highlights = 0;
  let reached = median;
  if (shift > 0 && rest > 0) {
    const l = clamp(median / 255, 0, 1);
    const weight = TONE_GAIN * (1 - l) * (1 - l) * smoothstep(0, 0.12, l);
    if (weight > 1) shadows = clamp(Math.round((100 * rest) / weight), 0, AUTO_LIMITS.shadows);
    if (shadows <= SNAP) shadows = 0;
    reached += (shadows / 100) * weight;
  } else if (shift < 0 && rest < 0) {
    const l = clamp(median / 255, 0, 1);
    const weight = TONE_GAIN * l * l * smoothstep(1, 0.88, l);
    if (weight > 1) highlights = clamp(Math.round((100 * rest) / weight), -AUTO_LIMITS.highlights, 0);
    if (highlights >= -SNAP) highlights = 0;
    reached += (highlights / 100) * weight;
  }

  // White balance, grey-world on the near-neutral pixels. Warmth is added
  // after the contrast slope, so the cast it has to cancel is scaled by it.
  let warmth = 0;
  let cast = 0;
  if (neutral >= total * NEUTRAL_SHARE) {
    cast = beyond((neutralCast / neutral) * factor, CAST_DEAD);
    // warmth w moves red by +0.35w and blue by -0.35w: red - blue by 0.7w.
    const full = -cast / (2 * WARMTH_STEP);
    warmth = full > 0
      ? clamp(Math.round(full * WARM_STRENGTH), 0, AUTO_LIMITS.warmth)
      : clamp(Math.round(full * COOL_STRENGTH), -AUTO_COOL_LIMIT, 0);
    if (Math.abs(warmth) <= SNAP) warmth = 0;
  }

  // Saturation. The slope scales chroma too; a cast being removed is chroma
  // that will no longer be there, so it is not counted.
  let saturation = 0;
  const chroma = Math.max(0, (chromaSum / total) * factor - Math.abs(warmth) * 2 * WARMTH_STEP);
  const enough = CHROMA_OK * clamp(reached / MEDIAN_TARGET, 0, 1);
  if (chroma >= CHROMA_GREY && chroma < enough) {
    const wanted = SATURATION_STRENGTH * (Math.min(enough / chroma, 2) - 1);
    saturation = clamp(Math.round(wanted * 100), 0, AUTO_LIMITS.saturation);
  } else if (chroma > CHROMA_LOUD) {
    saturation = clamp(Math.round((CHROMA_LOUD / chroma - 1) * 100 * SATURATION_STRENGTH), -AUTO_LIMITS.saturation, 0);
  }
  if (Math.abs(saturation) <= SNAP) saturation = 0;

  return { brightness, contrast, saturation, warmth, highlights, shadows };
}

/** True when a result would leave the photo as it is. */
export function isNoAdjustment(result) {
  return AUTO_FIELDS.every((id) => !result?.[id]);
}

/**
 * Runs autoAdjust on a small copy of a decoded photo ({ source, width, height },
 * as in imageSource.js). Browser only.
 */
export function autoAdjustPhoto(photo) {
  const scale = Math.min(1, ANALYSIS_SIDE / Math.max(photo.width, photo.height));
  const width = Math.max(1, Math.round(photo.width * scale));
  const height = Math.max(1, Math.round(photo.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(photo.source, 0, 0, width, height);
    return autoAdjust(ctx.getImageData(0, 0, width, height).data, width, height);
  } finally {
    // iOS Safari only gives a canvas's memory back when it is sized to nothing.
    canvas.width = 0;
    canvas.height = 0;
  }
}
