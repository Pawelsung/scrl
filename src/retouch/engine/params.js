// The whole state of one retouch, as plain data. History stores these objects,
// never pixels, so undo is cheap and "原圖" is always one reset away.
import { NEUTRAL_CROP, isNeutralCrop, normalizeCrop } from "../cropMath.js";

export const ADJUST_FIELDS = [
  { id: "brightness", label: "亮度", min: -100, max: 100 },
  { id: "contrast", label: "對比", min: -100, max: 100 },
  { id: "saturation", label: "飽和度", min: -100, max: 100 },
  { id: "warmth", label: "色溫", min: -100, max: 100 },
  { id: "highlights", label: "亮部", min: -100, max: 100 },
  { id: "shadows", label: "暗部", min: -100, max: 100 },
  { id: "sharpen", label: "銳化", min: 0, max: 100 },
  { id: "vignette", label: "暗角", min: -100, max: 100 },
];

export const NEUTRAL_RETOUCH_ADJUST = Object.freeze(
  Object.fromEntries(ADJUST_FIELDS.map((field) => [field.id, 0])),
);

// Beauty sliders only go up from zero; their effect is capped in the face
// geometry and the skin shader so the result stays the same person.
export const BEAUTY_FIELDS = [
  { id: "blemish", label: "祛痘", min: 0, max: 100 },
  { id: "smooth", label: "磨皮", min: 0, max: 100 },
  { id: "whiten", label: "美白", min: 0, max: 100 },
  { id: "eyeBright", label: "亮眼", min: 0, max: 100 },
  { id: "slim", label: "瘦臉", min: 0, max: 100 },
  { id: "smallFace", label: "小臉", min: 0, max: 100 },
  { id: "bigEye", label: "大眼", min: 0, max: 100 },
];

export const NEUTRAL_BEAUTY = Object.freeze(Object.fromEntries(BEAUTY_FIELDS.map((field) => [field.id, 0])));

export const DEFAULT_FILTER_STRENGTH = 100;

export const NEUTRAL_PARAMS = Object.freeze({
  adjust: NEUTRAL_RETOUCH_ADJUST,
  filter: Object.freeze({ id: "none", strength: DEFAULT_FILTER_STRENGTH }),
  beauty: NEUTRAL_BEAUTY,
  crop: NEUTRAL_CROP,
});

const clampTo = (value, min, max) => Math.max(min, Math.min(max, Math.round(Number(value) || 0)));

export function normalizeRetouchAdjust(adjust) {
  const result = {};
  for (const field of ADJUST_FIELDS) result[field.id] = clampTo(adjust?.[field.id], field.min, field.max);
  return result;
}

export function normalizeBeauty(beauty) {
  const result = {};
  for (const field of BEAUTY_FIELDS) result[field.id] = clampTo(beauty?.[field.id], field.min, field.max);
  return result;
}

export function normalizeParams(params) {
  return {
    adjust: normalizeRetouchAdjust(params?.adjust),
    beauty: normalizeBeauty(params?.beauty),
    filter: {
      id: typeof params?.filter?.id === "string" ? params.filter.id : "none",
      strength: clampTo(params?.filter?.strength ?? DEFAULT_FILTER_STRENGTH, 0, 100),
    },
    crop: normalizeCrop(params?.crop),
  };
}

/** True when rendering these params must give back the source untouched. */
export function isNeutralParams(params) {
  const clean = normalizeParams(params);
  const filterOff = clean.filter.id === "none" || clean.filter.strength === 0;
  return filterOff && ADJUST_FIELDS.every((field) => clean.adjust[field.id] === 0) && isNeutralBeauty(clean.beauty) && isNeutralCrop(clean.crop);
}

export function isNeutralBeauty(beauty) {
  return BEAUTY_FIELDS.every((field) => !beauty?.[field.id]);
}
