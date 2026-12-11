import test from "node:test";
import assert from "node:assert/strict";
import { getCoverCrop } from "../src/lib/imageCrop.js";
import { adjustKey, applyAdjustToPixels } from "../src/lib/imageAdjust.js";

test("cover crop keeps the box aspect and stays inside the source", () => {
  const crop = getCoverCrop(3000, 2000, 1);
  assert.deepEqual(crop, { x: 500, y: 0, width: 2000, height: 2000 });
  const tall = getCoverCrop(3000, 2000, 4 / 5, 2, 1, -1);
  assert.ok(Math.abs(tall.width / tall.height - 0.8) < 1e-9);
  assert.equal(tall.y, 0);
  assert.ok(Math.abs(tall.x + tall.width - 3000) < 1e-9);
  assert.equal(getCoverCrop(0, 10, 1), null);
});

test("neutral adjustment has no key and leaves pixels alone", () => {
  assert.equal(adjustKey({ brightness: 0, contrast: 0, saturation: 0, warmth: 0 }), "");
  assert.equal(adjustKey(null), "");
  const data = new Uint8ClampedArray([10, 120, 240, 255]);
  applyAdjustToPixels(data, {});
  assert.deepEqual([...data], [10, 120, 240, 255]);
});

test("full desaturation gives grey and keeps alpha", () => {
  const data = new Uint8ClampedArray([200, 100, 50, 128]);
  applyAdjustToPixels(data, { saturation: -100 });
  assert.equal(data[0], data[1]);
  assert.equal(data[1], data[2]);
  assert.equal(data[3], 128);
});

test("brightness raises values and clamps at white", () => {
  const data = new Uint8ClampedArray([100, 100, 100, 255, 250, 250, 250, 255]);
  applyAdjustToPixels(data, { brightness: 50 });
  assert.ok(data[0] > 100);
  assert.equal(data[4], 255);
});
