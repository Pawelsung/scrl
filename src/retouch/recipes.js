// Beauty recipes: a person's own slider sets, kept on this device only. A
// recipe stores numbers, never a photo.
import { BEAUTY_FIELDS, normalizeBeauty } from "./engine/params.js";

export const MAX_RECIPES = 6;

// A recipe is about the face. The backdrop belongs to one photo, so it is
// left out, and applying a recipe keeps whatever backdrop is set.
const recipeBeauty = (beauty) => normalizeBeauty({ ...beauty, bgMode: "none", bgColor: undefined });

export function applyRecipe(recipe, beauty) {
  return normalizeBeauty({ ...recipe.beauty, bgMode: beauty?.bgMode, bgColor: beauty?.bgColor });
}
export const RECIPES_KEY = "scrl.retouch.recipes.v1";

export function normalizeRecipes(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const entry of list) {
    const id = typeof entry?.id === "string" ? entry.id : "";
    const name = typeof entry?.name === "string" ? entry.name.trim().slice(0, 12) : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name, beauty: recipeBeauty(entry.beauty) });
    if (result.length === MAX_RECIPES) break;
  }
  return result;
}

/** The lowest "配方 N" not taken yet. */
export function nextRecipeName(list) {
  const taken = new Set(list.map((entry) => entry.name));
  for (let n = 1; ; n += 1) if (!taken.has(`配方 ${n}`)) return `配方 ${n}`;
}

export function addRecipe(list, beauty, id) {
  const clean = normalizeRecipes(list);
  if (clean.length >= MAX_RECIPES) return clean;
  return [...clean, { id, name: nextRecipeName(clean), beauty: recipeBeauty(beauty) }];
}

export function removeRecipe(list, id) {
  return normalizeRecipes(list).filter((entry) => entry.id !== id);
}

export function sameBeauty(a, b) {
  const x = normalizeBeauty(a);
  const y = normalizeBeauty(b);
  // The backdrop is not part of a recipe, so it does not count here either.
  return BEAUTY_FIELDS.every((field) => x[field.id] === y[field.id]) && x.lipColor === y.lipColor && x.toneColor === y.toneColor && x.eyeShadowColor === y.eyeShadowColor;
}

export function loadRecipes(storage) {
  try {
    return normalizeRecipes(JSON.parse(storage?.getItem(RECIPES_KEY) || "[]"));
  } catch {
    return [];
  }
}

/** False when the device refused to keep them (private mode, full storage). */
export function saveRecipes(storage, list) {
  try {
    storage.setItem(RECIPES_KEY, JSON.stringify(normalizeRecipes(list)));
    return true;
  } catch {
    return false;
  }
}
