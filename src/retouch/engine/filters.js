// Filters are recipes, not lookup images: a set of the same basic adjustments
// the sliders use, plus a fade and a tint for shadows and highlights. The first
// six carry the exact values of ADJUST_PRESETS in the carousel editor, so a
// photo looks the same whichever tool applied "暖陽".
import { ADJUST_PRESETS } from "../../lib/imageAdjust.js";

const NO_TINT = Object.freeze([0, 0, 0]);

const shared = ADJUST_PRESETS.map((preset) => ({
  id: preset.id,
  label: preset.label,
  basic: preset.adjust,
  fade: 0,
  tintShadows: NO_TINT,
  tintHighlights: NO_TINT,
}));

// Tints are RGB offsets in -1..1; fade is 0..1.
const extra = [
  {
    id: "film",
    label: "底片",
    basic: { brightness: 2, contrast: 6, saturation: -12, warmth: 10 },
    fade: 0.55,
    tintShadows: [-0.1, 0.12, 0.2],
    tintHighlights: [0.22, 0.12, -0.1],
  },
  {
    id: "cream",
    label: "奶油",
    basic: { brightness: 10, contrast: -12, saturation: -10, warmth: 16 },
    fade: 0.35,
    tintShadows: [0.1, 0.04, -0.04],
    tintHighlights: [0.14, 0.1, 0],
  },
  {
    id: "fresh",
    label: "清透",
    basic: { brightness: 8, contrast: 6, saturation: 12, warmth: -8 },
    fade: 0.1,
    tintShadows: [-0.04, 0.04, 0.1],
    tintHighlights: [0, 0.04, 0.06],
  },
  {
    id: "airy",
    label: "日系",
    basic: { brightness: 12, contrast: -16, saturation: -6, warmth: -4 },
    fade: 0.45,
    tintShadows: [-0.08, 0.1, 0.1],
    tintHighlights: [0.04, 0.08, 0.04],
  },
  {
    id: "vintage",
    label: "復古",
    basic: { brightness: 2, contrast: -6, saturation: -35, warmth: 28 },
    fade: 0.5,
    tintShadows: [0.16, 0.06, -0.08],
    tintHighlights: [0.2, 0.14, -0.06],
  },
  {
    id: "moody",
    label: "沉穩",
    basic: { brightness: -6, contrast: 22, saturation: -14, warmth: -6 },
    fade: 0.15,
    tintShadows: [-0.1, 0.02, 0.14],
    tintHighlights: [0.12, 0.06, -0.06],
  },
];

export const FILTERS = [...shared, ...extra];

const byId = new Map(FILTERS.map((filter) => [filter.id, filter]));

export function isKnownFilter(id) {
  return byId.has(id);
}

/**
 * The recipe scaled by strength (0..100), ready for the colour stage. Returns
 * null when the filter changes nothing, so callers can skip the stage.
 */
export function resolveFilter(filter) {
  const recipe = byId.get(filter?.id);
  const s = Math.max(0, Math.min(100, Number(filter?.strength ?? 100))) / 100;
  if (!recipe || recipe.id === "none" || s === 0) return null;
  return {
    basic: {
      brightness: recipe.basic.brightness * s,
      contrast: recipe.basic.contrast * s,
      saturation: recipe.basic.saturation * s,
      warmth: recipe.basic.warmth * s,
    },
    fade: recipe.fade * s,
    tintShadows: recipe.tintShadows.map((v) => v * s),
    tintHighlights: recipe.tintHighlights.map((v) => v * s),
  };
}
