import test from "node:test";
import assert from "node:assert/strict";
import { MAX_RECIPES, RECIPES_KEY, addRecipe, loadRecipes, nextRecipeName, normalizeRecipes, removeRecipe, sameBeauty, saveRecipes } from "../src/retouch/recipes.js";
import { NEUTRAL_BEAUTY, ONE_TAP_BEAUTY, SKIN_TONES, applyOneTap, isNeutralBeauty, isOneTapApplied, normalizeBeauty, skinToneGain } from "../src/retouch/engine/params.js";

const memory = () => { const data = new Map(); return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) }; };

test("one tap sets skin sliders only and leaves face shape alone", () => {
  const before = normalizeBeauty({ slim: 30, lip: 50, lipColor: "red" });
  const after = applyOneTap(before);
  for (const [id, value] of Object.entries(ONE_TAP_BEAUTY)) assert.equal(after[id], value);
  assert.equal(after.slim, 30);
  assert.equal(after.lip, 50);
  assert.equal(after.lipColor, "red");
  for (const id of ["smallFace", "smallHead", "bigEye", "nose", "chin"]) assert.equal(after[id], 0);
  assert.ok(isOneTapApplied(after));
  assert.ok(!isOneTapApplied(before));
  assert.ok(Object.values(ONE_TAP_BEAUTY).every((value) => value > 0 && value <= 45));
});

test("skin tone: a strength slider plus a shade that alone changes nothing", () => {
  assert.equal(normalizeBeauty({ toneColor: "nope" }).toneColor, NEUTRAL_BEAUTY.toneColor);
  assert.equal(normalizeBeauty({ toneColor: "wheat" }).toneColor, "wheat");
  assert.ok(isNeutralBeauty(normalizeBeauty({ toneColor: "wheat" })));
  assert.ok(!isNeutralBeauty(normalizeBeauty({ tone: 10 })));
  for (const tone of SKIN_TONES) for (const g of tone.gain) assert.ok(g >= 0.78 && g <= 1.08);
  assert.deepEqual(skinToneGain("nope"), SKIN_TONES[0].gain);
});

test("recipes: add, name, cap, remove, clean up bad data", () => {
  let list = [];
  for (let i = 0; i < MAX_RECIPES + 2; i += 1) list = addRecipe(list, { smooth: 10 + i }, `r${i}`);
  assert.equal(list.length, MAX_RECIPES);
  assert.equal(list[0].name, "配方 1");
  assert.equal(list[0].beauty.smooth, 10);
  list = removeRecipe(list, "r0");
  assert.equal(list.length, MAX_RECIPES - 1);
  assert.equal(nextRecipeName(list), "配方 1");
  assert.deepEqual(normalizeRecipes([null, { id: "a" }, { id: "a", name: "x", beauty: { smooth: 999 } }, { id: "a", name: "dup" }]), [{ id: "a", name: "x", beauty: normalizeBeauty({ smooth: 100 }) }]);
  assert.deepEqual(normalizeRecipes("junk"), []);
  assert.ok(sameBeauty({ smooth: 10 }, { smooth: 10, slim: 0 }));
  assert.ok(!sameBeauty({ smooth: 10 }, { smooth: 10, toneColor: "wheat" }));
  assert.ok(!sameBeauty({ eyeShadow: 30 }, { eyeShadow: 30, eyeShadowColor: "smoke" }));
  assert.ok(sameBeauty({ eyeShadow: 30, eyeShadowColor: "smoke" }, { eyeShadow: 30, eyeShadowColor: "smoke" }));
});

test("recipes survive storage, and broken storage gives an empty list", () => {
  const storage = memory();
  assert.ok(saveRecipes(storage, addRecipe([], { whiten: 30 }, "a")));
  assert.equal(loadRecipes(storage)[0].beauty.whiten, 30);
  storage.setItem(RECIPES_KEY, "{not json");
  assert.deepEqual(loadRecipes(storage), []);
  assert.deepEqual(loadRecipes(null), []);
  assert.equal(saveRecipes({ setItem() { throw new Error("full"); } }, []), false);
});

test("backdrop: counts as an edit, stays out of recipes, survives applying one", async () => {
  const { applyRecipe } = await import("../src/retouch/recipes.js");
  const { BACKDROP_COLORS, backdropRgb, isNeutralParams } = await import("../src/retouch/engine/params.js");
  assert.equal(normalizeBeauty({ bgMode: "nope", bgColor: "nope" }).bgMode, "none");
  assert.ok(isNeutralBeauty(normalizeBeauty({ bgColor: "blue" })));
  assert.ok(!isNeutralBeauty(normalizeBeauty({ bgMode: "clear" })));
  assert.ok(!isNeutralParams({ beauty: { bgMode: "color" } }));
  assert.deepEqual(backdropRgb("nope"), BACKDROP_COLORS[0].rgb);
  const [recipe] = addRecipe([], { smooth: 30, bgMode: "color", bgColor: "blue" }, "a");
  assert.equal(recipe.beauty.bgMode, "none");
  const applied = applyRecipe(recipe, { bgMode: "color", bgColor: "red" });
  assert.equal(applied.smooth, 30);
  assert.equal(applied.bgMode, "color");
  assert.equal(applied.bgColor, "red");
  assert.ok(sameBeauty(recipe.beauty, applied));
});

test("background blur: stays out of recipes and survives applying one, like the backdrop", async () => {
  const { applyRecipe } = await import("../src/retouch/recipes.js");
  const { BEAUTY_FIELDS, FACE_BEAUTY_FIELDS } = await import("../src/retouch/engine/params.js");
  assert.deepEqual(BEAUTY_FIELDS.filter((field) => !FACE_BEAUTY_FIELDS.includes(field)).map((field) => field.id), ["bgBlur"]);
  const [recipe] = addRecipe([], { smooth: 30, bgBlur: 60 }, "a");
  assert.equal(recipe.beauty.bgBlur, 0);
  const applied = applyRecipe(recipe, { bgBlur: 40 });
  assert.equal(applied.smooth, 30);
  assert.equal(applied.bgBlur, 40);
  // The same face with another background is still the same recipe.
  assert.ok(sameBeauty(recipe.beauty, applied));
  assert.ok(!sameBeauty(recipe.beauty, { smooth: 31, bgBlur: 40 }));
});
