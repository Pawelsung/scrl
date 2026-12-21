import test from "node:test";
import assert from "node:assert/strict";
import { AUTO_COOL_LIMIT, AUTO_FIELDS, AUTO_LIMITS, AUTO_ZERO, autoAdjust, contrastFactor, isNoAdjustment } from "../src/retouch/autoAdjust.js";
import { colorPixel } from "../src/retouch/engine/colorMath.js";
import { ADJUST_FIELDS, NEUTRAL_PARAMS } from "../src/retouch/engine/params.js";

const W = 96;
const H = 64;

// Small deterministic generator so failures can be reproduced.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * A stand-in for a normally exposed photo: luminance spread over the whole
 * range around a mid-grey median, moderate colour in changing hues, no cast.
 * `map` reshapes each pixel to make the faulty versions.
 */
function scene(map = (rgb) => rgb, seed = 7) {
  const next = rng(seed);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const base = 12 + 228 * (0.6 * (x / (W - 1)) + 0.4 * (y / (H - 1))) + (next() - 0.5) * 16;
      const hue = next() * Math.PI * 2;
      const amount = 12 + next() * 36;
      const rgb = map([
        base + amount * Math.cos(hue),
        base + amount * Math.cos(hue - 2.094),
        base + amount * Math.cos(hue + 2.094),
      ]);
      const i = (y * W + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = 255;
    }
  }
  return data;
}

const solid = (r, g, b, a = 255) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, a], i);
  return data;
};

const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const sorted = (values) => Float64Array.from(values).sort();
const at = (values, share) => values[Math.round(share * (values.length - 1))];

/** Median luminance, 1st–99th percentile spread and mean red-minus-blue. */
function measure(data) {
  const lumas = [];
  let cast = 0;
  for (let i = 0; i < data.length; i += 4) {
    lumas.push(luma(data[i], data[i + 1], data[i + 2]));
    cast += data[i] - data[i + 2];
  }
  const s = sorted(lumas);
  return { median: at(s, 0.5), spread: at(s, 0.99) - at(s, 0.01), cast: cast / lumas.length };
}

/** The pixels after the real colour stage has applied the sliders. */
function applied(data, adjust) {
  const params = { ...NEUTRAL_PARAMS, adjust: { ...NEUTRAL_PARAMS.adjust, ...adjust } };
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out.set(colorPixel([data[i], data[i + 1], data[i + 2]], params), i);
    out[i + 3] = 255;
  }
  return out;
}

function assertInRange(result) {
  assert.deepEqual(Object.keys(result).sort(), [...AUTO_FIELDS].sort());
  for (const id of AUTO_FIELDS) {
    const field = ADJUST_FIELDS.find((f) => f.id === id);
    assert.ok(Number.isInteger(result[id]), `${id} is an integer`);
    assert.ok(result[id] >= field.min && result[id] <= field.max, `${id} inside the slider`);
    assert.ok(Math.abs(result[id]) <= AUTO_LIMITS[id], `${id} inside its cap`);
  }
}

test("a normally exposed photo is left alone", () => {
  for (const seed of [7, 8, 9]) {
    const result = autoAdjust(scene(undefined, seed), W, H);
    assertInRange(result);
    for (const id of AUTO_FIELDS) assert.ok(Math.abs(result[id]) <= 3, `${id}=${result[id]} (seed ${seed})`);
  }
  assert.ok(isNoAdjustment(autoAdjust(scene(), W, H)));
});

test("an underexposed photo is lifted and its median moves up", () => {
  const dark = scene((rgb) => rgb.map((v) => v * 0.38));
  const result = autoAdjust(dark, W, H);
  assertInRange(result);
  assert.ok(result.brightness > 0 || result.shadows > 0, JSON.stringify(result));
  const before = measure(dark);
  const after = measure(applied(dark, result));
  assert.ok(after.median > before.median + 15, `${before.median} -> ${after.median}`);
  assert.ok(Math.abs(120 - after.median) < Math.abs(120 - before.median));
  assert.ok(after.median < 140, "not pushed past normal");
});

test("an overexposed photo is brought down", () => {
  const bright = scene((rgb) => rgb.map((v) => 255 - (255 - v) * 0.4));
  const result = autoAdjust(bright, W, H);
  assertInRange(result);
  assert.ok(result.brightness < 0 || result.highlights < 0, JSON.stringify(result));
  const before = measure(bright);
  const after = measure(applied(bright, result));
  assert.ok(after.median < before.median - 10, `${before.median} -> ${after.median}`);
  assert.ok(after.median > 100);
});

test("a hazy photo gets more contrast and keeps its exposure", () => {
  const hazy = scene((rgb) => rgb.map((v) => 128 + (v - 128) * 0.4));
  const result = autoAdjust(hazy, W, H);
  assertInRange(result);
  assert.ok(result.contrast > 10, JSON.stringify(result));
  const before = measure(hazy);
  const after = measure(applied(hazy, result));
  assert.ok(after.spread > before.spread * 1.2, `${before.spread} -> ${after.spread}`);
  assert.ok(Math.abs(after.median - before.median) < 8);
});

test("a blue cast is warmed, within the cap, and the cast shrinks", () => {
  const blue = scene(([r, g, b]) => [r - 22, g, b + 22]);
  const result = autoAdjust(blue, W, H);
  assertInRange(result);
  assert.ok(result.warmth > 5, JSON.stringify(result));
  assert.ok(result.warmth <= AUTO_LIMITS.warmth);
  const before = measure(blue);
  const after = measure(applied(blue, result));
  assert.ok(before.cast < -30);
  assert.ok(Math.abs(after.cast) < Math.abs(before.cast) - 8, `${before.cast} -> ${after.cast}`);
  assert.ok(after.cast < 0, "corrected part of the way, never past neutral");

  // An extreme cast still stops at the cap.
  const extreme = autoAdjust(scene(([r, g, b]) => [r - 35, g, b + 35]), W, H);
  assertInRange(extreme);
  assert.ok(extreme.warmth > 0 && extreme.warmth <= AUTO_LIMITS.warmth);
});

test("warm light is mostly kept: cooling is weaker than warming", () => {
  const warm = autoAdjust(scene(([r, g, b]) => [r + 22, g, b - 22]), W, H);
  const cool = autoAdjust(scene(([r, g, b]) => [r - 22, g, b + 22]), W, H);
  assertInRange(warm);
  assert.ok(warm.warmth <= 0 && warm.warmth >= -AUTO_COOL_LIMIT, JSON.stringify(warm));
  assert.ok(Math.abs(warm.warmth) < cool.warmth);
});

test("a night scene with bright lights is not turned into day", () => {
  // Mostly near-black, with a tenth of the frame lit.
  const next = rng(3);
  const night = scene((rgb) => (next() < 0.1 ? rgb.map((v) => 150 + v * 0.4) : rgb.map((v) => v * 0.16)));
  const result = autoAdjust(night, W, H);
  assertInRange(result);
  const before = measure(night);
  const after = measure(applied(night, result));
  assert.ok(before.median < 30);
  assert.ok(after.median < 70, `${before.median} -> ${after.median}`);
});

test("a washed-out photo gets some saturation, a black-and-white one none", () => {
  const pale = scene((rgb) => {
    const l = luma(...rgb);
    return rgb.map((v) => l + (v - l) * 0.35);
  });
  const result = autoAdjust(pale, W, H);
  assertInRange(result);
  assert.ok(result.saturation > 5, JSON.stringify(result));

  const grey = autoAdjust(scene((rgb) => { const l = luma(...rgb); return [l, l, l]; }), W, H);
  assertInRange(grey);
  assert.equal(grey.saturation, 0);
  assert.equal(grey.warmth, 0);
});

test("flat, empty and broken input all return zeros", () => {
  for (const data of [solid(0, 0, 0), solid(255, 255, 255), solid(40, 90, 200), solid(128, 128, 128), solid(250, 20, 20)]) {
    assert.deepEqual(autoAdjust(data, W, H), AUTO_ZERO);
  }
  assert.deepEqual(autoAdjust(solid(10, 200, 30, 0), W, H), AUTO_ZERO, "fully transparent");
  assert.deepEqual(autoAdjust(new Uint8ClampedArray(0), 0, 0), AUTO_ZERO);
  assert.deepEqual(autoAdjust(null, 10, 10), AUTO_ZERO);
  assert.deepEqual(autoAdjust(new Uint8ClampedArray(16), 100, 100), AUTO_ZERO, "shorter than width × height says");
  assert.ok(isNoAdjustment(AUTO_ZERO));
  assert.ok(!isNoAdjustment({ ...AUTO_ZERO, shadows: 4 }));
});

test("every output is an integer inside its range, whatever the picture", () => {
  const next = rng(11);
  for (let n = 0; n < 300; n += 1) {
    const gain = 0.1 + next() * 1.6;
    const lift = (next() - 0.5) * 260;
    const squeeze = 0.05 + next() * 1.2;
    const tint = [(next() - 0.5) * 120, (next() - 0.5) * 120, (next() - 0.5) * 120];
    const data = scene((rgb) => rgb.map((v, c) => 128 + (v * gain + lift - 128) * squeeze + tint[c]), 100 + n);
    assertInRange(autoAdjust(data, W, H));
  }
  // Pure noise and hard black/white halves.
  const noise = new Uint8ClampedArray(W * H * 4).map(() => Math.floor(next() * 256));
  assertInRange(autoAdjust(noise, W, H));
  const halves = new Uint8ClampedArray(W * H * 4).map((_, i) => (i % (W * 4) < W * 2 ? 0 : 255));
  assertInRange(autoAdjust(halves, W, H));
});

test("running it again on its own result asks for much less", () => {
  const dark = scene((rgb) => rgb.map((v) => v * 0.38));
  const first = autoAdjust(dark, W, H);
  const second = autoAdjust(applied(dark, first), W, H);
  const size = (r) => AUTO_FIELDS.reduce((sum, id) => sum + Math.abs(r[id]), 0);
  assert.ok(size(second) < size(first) / 2, `${JSON.stringify(first)} then ${JSON.stringify(second)}`);
});

test("contrastFactor matches the colour stage", () => {
  assert.equal(contrastFactor(0), 1);
  for (const contrast of [-40, 10, 35]) {
    const [v] = colorPixel([200, 200, 200], { ...NEUTRAL_PARAMS, adjust: { ...NEUTRAL_PARAMS.adjust, contrast } });
    assert.ok(Math.abs(v - (contrastFactor(contrast) * (200 - 128) + 128)) <= 0.5);
  }
});
