import test from "node:test";
import assert from "node:assert/strict";
import { applyAdjustToPixels, ADJUST_PRESETS } from "../src/lib/imageAdjust.js";
import { colorPixel, vignetteFactor } from "../src/retouch/engine/colorMath.js";
import { FILTERS, resolveFilter } from "../src/retouch/engine/filters.js";
import { ADJUST_FIELDS, NEUTRAL_PARAMS, isNeutralParams, normalizeParams } from "../src/retouch/engine/params.js";
import { fitWithin } from "../src/retouch/engine/imageSource.js";
import { exportFilename, EXPORT_FORMATS } from "../src/retouch/engine/exportImage.js";
import { sharpenRadius } from "../src/retouch/engine/engine.js";

// Small deterministic generator so failures can be reproduced.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test("neutral params return every colour untouched", () => {
  const next = rng(1);
  assert.ok(isNeutralParams(NEUTRAL_PARAMS));
  assert.ok(isNeutralParams(null));
  for (let i = 0; i < 2000; i += 1) {
    const rgb = [Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256)];
    assert.deepEqual(colorPixel(rgb, NEUTRAL_PARAMS, [next(), next()], [0, 0, 0]), rgb);
  }
  for (const rgb of [[0, 0, 0], [255, 255, 255], [255, 0, 0], [1, 254, 128]]) {
    assert.deepEqual(colorPixel(rgb, NEUTRAL_PARAMS), rgb);
  }
});

test("the four shared sliders match the carousel editor's pixels within 1", () => {
  const next = rng(2);
  const pick = () => Math.round(next() * 200 - 100);
  let worst = 0;
  for (let i = 0; i < 4000; i += 1) {
    const basic = { brightness: pick(), contrast: pick(), saturation: pick(), warmth: pick() };
    const rgb = [Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256)];
    const expected = applyAdjustToPixels(new Uint8ClampedArray([...rgb, 255]), basic);
    const actual = colorPixel(rgb, { adjust: basic });
    for (let c = 0; c < 3; c += 1) worst = Math.max(worst, Math.abs(actual[c] - expected[c]));
  }
  assert.ok(worst <= 1, `largest difference was ${worst}`);
});

test("shared filters at full strength match the carousel editor's presets", () => {
  const next = rng(3);
  for (const preset of ADJUST_PRESETS) {
    assert.ok(FILTERS.some((filter) => filter.id === preset.id && filter.label === preset.label));
    for (let i = 0; i < 300; i += 1) {
      const rgb = [Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256)];
      const expected = applyAdjustToPixels(new Uint8ClampedArray([...rgb, 255]), preset.adjust);
      const actual = colorPixel(rgb, { filter: { id: preset.id, strength: 100 } });
      for (let c = 0; c < 3; c += 1) assert.ok(Math.abs(actual[c] - expected[c]) <= 1);
    }
  }
});

test("a filter at zero strength, or an unknown one, changes nothing", () => {
  for (const filter of FILTERS) {
    assert.equal(resolveFilter({ id: filter.id, strength: 0 }), null);
    assert.deepEqual(colorPixel([40, 130, 220], { filter: { id: filter.id, strength: 0 } }), [40, 130, 220]);
  }
  assert.equal(resolveFilter({ id: "nope", strength: 100 }), null);
  assert.equal(resolveFilter({ id: "none", strength: 100 }), null);
  assert.ok(isNeutralParams({ filter: { id: "film", strength: 0 } }));
  assert.ok(!isNeutralParams({ filter: { id: "film", strength: 1 } }));
});

test("filter strength scales the effect and every filter has a unique id", () => {
  assert.equal(new Set(FILTERS.map((filter) => filter.id)).size, FILTERS.length);
  const base = [90, 120, 160];
  for (const filter of FILTERS.filter((entry) => entry.id !== "none")) {
    const half = colorPixel(base, { filter: { id: filter.id, strength: 50 } });
    const full = colorPixel(base, { filter: { id: filter.id, strength: 100 } });
    const distance = (a) => a.reduce((sum, v, i) => sum + Math.abs(v - base[i]), 0);
    assert.ok(distance(full) > 0, `${filter.id} does nothing`);
    assert.ok(distance(half) <= distance(full) + 3, `${filter.id} is stronger at half strength`);
  }
});

test("shadows and highlights move their own end and leave pure black and white alone", () => {
  const dark = [40, 40, 40];
  const bright = [215, 215, 215];
  assert.ok(colorPixel(dark, { adjust: { shadows: 60 } })[0] > dark[0] + 10);
  assert.ok(colorPixel(bright, { adjust: { shadows: 60 } })[0] - bright[0] <= 3);
  assert.ok(colorPixel(bright, { adjust: { highlights: -60 } })[0] < bright[0] - 10);
  assert.ok(dark[0] - colorPixel(dark, { adjust: { highlights: -60 } })[0] <= 3);
  assert.deepEqual(colorPixel([0, 0, 0], { adjust: { shadows: 100, highlights: 100 } }), [0, 0, 0]);
  assert.deepEqual(colorPixel([255, 255, 255], { adjust: { shadows: -100, highlights: -100 } }), [255, 255, 255]);
});

test("vignette leaves the centre alone and darkens corners most", () => {
  assert.equal(vignetteFactor(0.5, 0.5, 100), 1);
  assert.equal(vignetteFactor(0.6, 0.6, 100), 1);
  assert.ok(vignetteFactor(0, 0, 100) < vignetteFactor(0.5, 0, 100));
  assert.ok(Math.abs(vignetteFactor(0, 0, 100) - 0.4) < 1e-9);
  assert.ok(vignetteFactor(1, 1, -100) > 1);
  assert.equal(vignetteFactor(0, 0, 0), 1);
});

test("sharpen leaves flat areas alone and raises contrast across an edge", () => {
  const flat = colorPixel([100, 100, 100], { adjust: { sharpen: 100 } }, [0.5, 0.5], [400, 400, 400]);
  assert.deepEqual(flat, [100, 100, 100]);
  const edge = colorPixel([100, 100, 100], { adjust: { sharpen: 100 } }, [0.5, 0.5], [360, 360, 360]);
  assert.ok(edge[0] > 100);
  assert.equal(sharpenRadius(1600, 1200), 1);
  assert.equal(sharpenRadius(800, 600), 1);
  assert.equal(sharpenRadius(3000, 4000), 2.5);
});

test("params are clamped, rounded and filled in", () => {
  const clean = normalizeParams({ adjust: { brightness: 400, sharpen: -20, warmth: "12.6" }, filter: { id: 7, strength: 250 } });
  assert.equal(clean.adjust.brightness, 100);
  assert.equal(clean.adjust.sharpen, 0);
  assert.equal(clean.adjust.warmth, 13);
  assert.equal(clean.filter.id, "none");
  assert.equal(clean.filter.strength, 100);
  assert.deepEqual(Object.keys(clean.adjust), ADJUST_FIELDS.map((field) => field.id));
});

test("working size respects the longest side and the pixel budget", () => {
  assert.deepEqual(fitWithin(1512, 2016), { width: 1512, height: 2016, scale: 1 });
  const big = fitWithin(8000, 6000);
  assert.equal(big.width, 4096);
  assert.equal(big.height, 3072);
  const pano = fitWithin(12000, 3000, 4096, 4_000_000);
  assert.ok(pano.width * pano.height <= 4_000_000 * 1.001);
  assert.ok(Math.abs(pano.width / pano.height - 4) < 0.01);
  assert.deepEqual(fitWithin(0, 100), { width: 0, height: 0, scale: 0 });
  assert.equal(fitWithin(4000, 3000, 1600).width, 1600);
});

test("export names keep the photo's name and take the format's extension", () => {
  const [jpeg, png] = EXPORT_FORMATS;
  assert.equal(exportFilename("IMG_1234.HEIC", jpeg), "IMG_1234-retouched.jpg");
  assert.equal(exportFilename("my.trip.photo.png", png), "my.trip.photo-retouched.png");
  assert.equal(exportFilename("", jpeg), "photo-retouched.jpg");
});

test("a photo edited again keeps one -retouched suffix", () => {
  const jpeg = EXPORT_FORMATS.find((format) => format.id === "jpeg");
  assert.equal(exportFilename("red-retouched.jpg", jpeg), "red-retouched.jpg");
  assert.equal(exportFilename("red-retouched-retouched.jpg", jpeg), "red-retouched.jpg");
});
