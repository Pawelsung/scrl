// The whole state of one retouch, as plain data. History stores these objects,
// never pixels, so undo is cheap and "原圖" is always one reset away.
import { normalizeHeal } from "../heal.js";
import { NEUTRAL_CROP, isNeutralCrop, normalizeCrop } from "../cropMath.js";
import { normalizeOverlays } from "../overlays.js";
import { normalizeStrokes } from "../brushes.js";
import { NEUTRAL_FRAME, isNeutralFrame, normalizeFrame } from "../frame.js";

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
  { id: "tone", label: "膚色", min: 0, max: 100 },
  { id: "eyeBright", label: "亮眼", min: 0, max: 100 },
  { id: "slim", label: "瘦臉", min: 0, max: 100 },
  { id: "smallFace", label: "小臉", min: 0, max: 100 },
  { id: "smallHead", label: "小頭", min: 0, max: 100 },
  { id: "bigEye", label: "大眼", min: 0, max: 100 },
  { id: "nose", label: "瘦鼻", min: 0, max: 100 },
  { id: "chin", label: "下巴", min: -100, max: 100 },
  { id: "forehead", label: "額頭", min: -100, max: 100 },
  { id: "mouth", label: "嘴巴", min: -100, max: 100 },
  { id: "darkCircle", label: "去黑眼圈", min: 0, max: 100 },
  { id: "teeth", label: "牙齒美白", min: 0, max: 100 },
  { id: "lip", label: "口紅", min: 0, max: 100 },
  { id: "blush", label: "腮紅", min: 0, max: 100 },
  { id: "wrinkle", label: "祛皺", min: 0, max: 100 },
  { id: "eyeBag", label: "眼袋", min: 0, max: 100 },
  { id: "doubleChin", label: "雙下巴", min: 0, max: 100 },
  { id: "brow", label: "眉毛", min: 0, max: 100 },
  { id: "eyeliner", label: "眼線", min: 0, max: 100 },
  { id: "eyeShadow", label: "眼影", min: 0, max: 100 },
  { id: "lash", label: "睫毛", min: 0, max: 100 },
  { id: "contour", label: "修容", min: 0, max: 100 },
  { id: "bgBlur", label: "背景虛化", min: 0, max: 100 },
];

// The sliders about the face. Background blur lives with the beauty values
// (it needs the same person mask) but belongs to the photo, so the beauty
// tool, its reset and its recipes leave it to the background tool.
export const BACKGROUND_FIELD_IDS = Object.freeze(["bgBlur"]);
export const FACE_BEAUTY_FIELDS = BEAUTY_FIELDS.filter((field) => !BACKGROUND_FIELD_IDS.includes(field.id));

// Picking a lipstick, eye shadow or skin shade while its slider is at 0 sets
// the slider to this, so the shade shows at once.
export const DEFAULT_SHADE_STRENGTH = 50;

// Lipstick shades, as [r, g, b]. The lips keep their own light and shadow; the
// shade only replaces their colour.
export const LIP_COLORS = [
  { id: "bean", label: "豆沙", rgb: [176, 96, 96] },
  { id: "red", label: "正紅", rgb: [196, 40, 52] },
  { id: "coral", label: "珊瑚", rgb: [226, 104, 88] },
  { id: "rose", label: "玫瑰", rgb: [200, 80, 116] },
  { id: "berry", label: "莓果", rgb: [142, 44, 84] },
  { id: "nude", label: "裸色", rgb: [198, 134, 118] },
];
export const DEFAULT_LIP_COLOR = LIP_COLORS[0].id;

export function lipColorRgb(id) {
  return (LIP_COLORS.find((entry) => entry.id === id) || LIP_COLORS[0]).rgb;
}

// Skin tones: what each colour channel of the skin is multiplied by at full
// strength. Small on purpose, so the face keeps its own shading.
export const SKIN_TONES = [
  { id: "cool", label: "冷白", gain: [1.0, 1.02, 1.07] },
  { id: "pink", label: "粉白", gain: [1.06, 0.99, 1.03] },
  { id: "wheat", label: "小麥", gain: [0.97, 0.9, 0.8] },
];
export const DEFAULT_SKIN_TONE = SKIN_TONES[0].id;

export function skinToneGain(id) {
  return (SKIN_TONES.find((entry) => entry.id === id) || SKIN_TONES[0]).gain;
}

// Eye shadow shades, as [r, g, b]. Like lipstick, the shade follows the
// eyelid's own light and shadow.
export const EYE_SHADOW_COLORS = [
  { id: "earth", label: "大地", rgb: [150, 104, 84] },
  { id: "peach", label: "蜜桃", rgb: [214, 140, 116] },
  { id: "rose", label: "玫瑰", rgb: [190, 112, 128] },
  { id: "smoke", label: "煙燻", rgb: [104, 90, 98] },
];
export const DEFAULT_EYE_SHADOW_COLOR = EYE_SHADOW_COLORS[0].id;

export function eyeShadowRgb(id) {
  return (EYE_SHADOW_COLORS.find((entry) => entry.id === id) || EYE_SHADOW_COLORS[0]).rgb;
}

// Cut-out: what replaces everything that is not a person. "clear" leaves it
// see-through, which only a PNG can keep.
export const BACKDROP_MODES = [
  { id: "none", label: "原本的背景" },
  { id: "color", label: "換成純色" },
  { id: "clear", label: "透明" },
];
export const BACKDROP_COLORS = [
  { id: "white", label: "白", rgb: [255, 255, 255] },
  { id: "blue", label: "藍", rgb: [67, 142, 219] },
  { id: "red", label: "紅", rgb: [200, 22, 38] },
  { id: "grey", label: "灰", rgb: [222, 222, 222] },
  { id: "black", label: "黑", rgb: [0, 0, 0] },
];

export function backdropRgb(id) {
  return (BACKDROP_COLORS.find((entry) => entry.id === id) || BACKDROP_COLORS[0]).rgb;
}

export const NEUTRAL_BEAUTY = Object.freeze({
  ...Object.fromEntries(BEAUTY_FIELDS.map((field) => [field.id, 0])),
  lipColor: DEFAULT_LIP_COLOR,
  toneColor: DEFAULT_SKIN_TONE,
  eyeShadowColor: DEFAULT_EYE_SHADOW_COLOR,
  bgMode: "none",
  bgColor: BACKDROP_COLORS[0].id,
});

// One tap: a gentle set for skin only. Face shape is left to the person.
export const ONE_TAP_BEAUTY = Object.freeze({ blemish: 40, smooth: 40, whiten: 20, darkCircle: 35, eyeBright: 25 });

export function applyOneTap(beauty) {
  return normalizeBeauty({ ...beauty, ...ONE_TAP_BEAUTY });
}

export function isOneTapApplied(beauty) {
  return Object.entries(ONE_TAP_BEAUTY).every(([id, value]) => beauty?.[id] === value);
}

// Body shaping. Like the beauty sliders, each is capped in body/geometry.js.
// 肩寬 goes both ways: negative narrows the shoulders, positive widens them.
export const BODY_FIELDS = [
  { id: "height", label: "增高", min: 0, max: 100 },
  { id: "waist", label: "瘦腰", min: 0, max: 100 },
  { id: "arm", label: "瘦手臂", min: 0, max: 100 },
  { id: "leg", label: "瘦腿", min: 0, max: 100 },
  { id: "shoulder", label: "肩寬", min: -100, max: 100 },
];

export const NEUTRAL_BODY = Object.freeze(Object.fromEntries(BODY_FIELDS.map((field) => [field.id, 0])));

export const DEFAULT_FILTER_STRENGTH = 100;

export const NEUTRAL_PARAMS = Object.freeze({
  adjust: NEUTRAL_RETOUCH_ADJUST,
  filter: Object.freeze({ id: "none", strength: DEFAULT_FILTER_STRENGTH }),
  beauty: NEUTRAL_BEAUTY,
  body: NEUTRAL_BODY,
  heal: Object.freeze([]),
  crop: NEUTRAL_CROP,
  // Text and stickers. The engine never sees them: they are drawn on top.
  overlays: Object.freeze([]),
  // Brush strokes (mosaic, blur, doodles) and the border, drawn on top the same way.
  strokes: Object.freeze([]),
  frame: NEUTRAL_FRAME,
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
  result.lipColor = LIP_COLORS.some((entry) => entry.id === beauty?.lipColor) ? beauty.lipColor : DEFAULT_LIP_COLOR;
  result.toneColor = SKIN_TONES.some((entry) => entry.id === beauty?.toneColor) ? beauty.toneColor : DEFAULT_SKIN_TONE;
  result.eyeShadowColor = EYE_SHADOW_COLORS.some((entry) => entry.id === beauty?.eyeShadowColor) ? beauty.eyeShadowColor : DEFAULT_EYE_SHADOW_COLOR;
  result.bgMode = BACKDROP_MODES.some((entry) => entry.id === beauty?.bgMode) ? beauty.bgMode : "none";
  result.bgColor = BACKDROP_COLORS.some((entry) => entry.id === beauty?.bgColor) ? beauty.bgColor : BACKDROP_COLORS[0].id;
  return result;
}

export function normalizeBody(body) {
  const result = {};
  for (const field of BODY_FIELDS) result[field.id] = clampTo(body?.[field.id], field.min, field.max);
  return result;
}

export function normalizeParams(params) {
  return {
    adjust: normalizeRetouchAdjust(params?.adjust),
    beauty: normalizeBeauty(params?.beauty),
    body: normalizeBody(params?.body),
    heal: normalizeHeal(params?.heal),
    filter: {
      id: typeof params?.filter?.id === "string" ? params.filter.id : "none",
      strength: clampTo(params?.filter?.strength ?? DEFAULT_FILTER_STRENGTH, 0, 100),
    },
    crop: normalizeCrop(params?.crop),
    overlays: normalizeOverlays(params?.overlays),
    strokes: normalizeStrokes(params?.strokes),
    frame: normalizeFrame(params?.frame),
  };
}

/** True when rendering these params must give back the source untouched. */
export function isNeutralParams(params) {
  const clean = normalizeParams(params);
  const filterOff = clean.filter.id === "none" || clean.filter.strength === 0;
  return filterOff && clean.heal.length === 0 && clean.overlays.length === 0 && clean.strokes.length === 0 && isNeutralFrame(clean.frame) && ADJUST_FIELDS.every((field) => clean.adjust[field.id] === 0) && isNeutralBeauty(clean.beauty) && isNeutralBody(clean.body) && isNeutralCrop(clean.crop);
}

export function isNeutralBeauty(beauty) {
  return BEAUTY_FIELDS.every((field) => !beauty?.[field.id]) && (!beauty?.bgMode || beauty.bgMode === "none");
}

export function isNeutralBody(body) {
  return BODY_FIELDS.every((field) => !body?.[field.id]);
}
