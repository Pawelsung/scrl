import test from "node:test";
import assert from "node:assert/strict";
import { FIT_VIEW, MAX_VIEW_ZOOM, clampView, fitScale, zoomAt } from "../src/retouch/viewMath.js";

const photo = { width: 1200, height: 1600 };
const viewport = { width: 800, height: 600 };

test("fit scale uses the tighter side and respects padding", () => {
  assert.equal(fitScale(photo, viewport), 0.375);
  assert.equal(fitScale(photo, viewport, 50), 500 / 1600);
  assert.equal(fitScale({ width: 0, height: 10 }, viewport), 0);
});

test("a fitted photo cannot be dragged", () => {
  assert.deepEqual(clampView({ zoom: 1, x: 300, y: -300 }, photo, viewport), { zoom: 1, x: 0, y: 0 });
});

test("a zoomed photo can be dragged only until its edge meets the viewport's", () => {
  // At zoom 4 the photo is 1800x2400 on an 800x600 viewport.
  const view = clampView({ zoom: 4, x: 9999, y: -9999 }, photo, viewport);
  assert.deepEqual(view, { zoom: 4, x: 500, y: -900 });
});

test("zoom is limited and keeps the pointed-at spot still", () => {
  assert.equal(zoomAt(FIT_VIEW, 100, { x: 0, y: 0 }, photo, viewport).zoom, MAX_VIEW_ZOOM);
  assert.equal(zoomAt(FIT_VIEW, 0.01, { x: 0, y: 0 }, photo, viewport).zoom, 1);
  const point = { x: 100, y: 50 };
  const before = { zoom: 2, x: 20, y: -30 };
  const after = zoomAt(before, 2, point, photo, viewport);
  // The photo point under the cursor: (point - offset) / zoom must not change.
  assert.ok(Math.abs((point.x - before.x) / before.zoom - (point.x - after.x) / after.zoom) < 1e-9);
  assert.ok(Math.abs((point.y - before.y) / before.zoom - (point.y - after.y) / after.zoom) < 1e-9);
});
