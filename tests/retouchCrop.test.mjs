import test from "node:test";
import assert from "node:assert/strict";
import {
  IDENTITY_MATRIX,
  MIN_CROP_SIDE,
  NEUTRAL_CROP,
  boxAspect,
  coverScale,
  cropView,
  fitRatio,
  flipCrop,
  frameSize,
  isNeutralCrop,
  moveCrop,
  normalizeCrop,
  ratioValue,
  resizeCrop,
  rotateCrop,
} from "../src/retouch/cropMath.js";
import { IDENTITY_UV_MATRIX } from "../src/retouch/engine/engine.js";
import { NEUTRAL_PARAMS, isNeutralParams, normalizeParams } from "../src/retouch/engine/params.js";

const photo = { width: 400, height: 300 };
const crop = (patch) => normalizeCrop({ ...NEUTRAL_CROP, ...patch });

// Output uv → photo uv, the way the shader applies the column-major matrix.
const apply = (m, u, v) => [m[0] * u + m[3] * v + m[6], m[1] * u + m[4] * v + m[7]];
const near = (actual, expected, eps = 1e-9) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) <= eps, `${actual} is not ${expected}`));
};
// Photo corners, named by where they are in the untouched photo.
const TL = [0, 0];
const TR = [1, 0];
const BL = [0, 1];
const BR = [1, 1];
const corners = (view) => [apply(view.uvMatrix, 0, 0), apply(view.uvMatrix, 1, 0), apply(view.uvMatrix, 0, 1), apply(view.uvMatrix, 1, 1)];
const assertCorners = (view, expected) => corners(view).forEach((corner, i) => near(corner, expected[i]));

test("a neutral crop is the engine's identity, at the photo's own size", () => {
  const view = cropView(NEUTRAL_CROP, photo);
  assert.deepEqual(view.uvMatrix, [...IDENTITY_UV_MATRIX]);
  assert.deepEqual(view.uvMatrix, [...IDENTITY_MATRIX]);
  assert.equal(view.width, 400);
  assert.equal(view.height, 300);
  assert.equal(view.photoScale, 1);
  assert.ok(isNeutralCrop(NEUTRAL_CROP));
  // A ratio lock that changes nothing is still neutral.
  assert.ok(isNeutralCrop(crop({ ratio: "original" })));
  assert.deepEqual(cropView(crop({ ratio: "original" }), photo).uvMatrix, [...IDENTITY_MATRIX]);
});

test("crop is part of the retouch params", () => {
  assert.deepEqual(normalizeParams(null).crop, { ...NEUTRAL_CROP });
  assert.ok(isNeutralParams(NEUTRAL_PARAMS));
  assert.ok(!isNeutralParams({ crop: { ...NEUTRAL_CROP, rotate: 90 } }));
  assert.ok(!isNeutralParams({ crop: { ...NEUTRAL_CROP, width: 0.5 } }));
});

test("normalize keeps every value in range", () => {
  const clean = normalizeCrop({ x: 0.9, y: -3, width: 0.5, height: 0, rotate: -90, flipX: 1, straighten: 40, ratio: "7:3" });
  assert.deepEqual(clean, { x: 0.5, y: 0, width: 0.5, height: MIN_CROP_SIDE, rotate: 270, flipX: true, flipY: false, straighten: 15, ratio: "free" });
  assert.equal(normalizeCrop({ rotate: 450 }).rotate, 90);
  assert.equal(normalizeCrop({ straighten: "abc" }).straighten, 0);
});

test("a plain crop maps the output onto the chosen part of the photo", () => {
  const view = cropView(crop({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }), photo);
  assert.equal(view.width, 200);
  assert.equal(view.height, 75);
  assertCorners(view, [[0.25, 0.5], [0.75, 0.5], [0.25, 0.75], [0.75, 0.75]]);
  assert.equal(view.photoScale, 1);
});

test("a crop that falls between pixels is snapped to whole ones", () => {
  const view = cropView(crop({ x: 0.1012, y: 0.2021, width: 0.3333, height: 0.4444 }), photo);
  const [x0, y0] = apply(view.uvMatrix, 0, 0);
  const [x1, y1] = apply(view.uvMatrix, 1, 1);
  for (const value of [x0 * 400, x1 * 400, y0 * 300, y1 * 300]) assert.ok(Math.abs(value - Math.round(value)) < 1e-9);
  assert.equal(view.width, Math.round((x1 - x0) * 400));
  assert.equal(view.height, Math.round((y1 - y0) * 300));
});

test("quarter turns swap the output's sides and move the corners clockwise", () => {
  const right = cropView(crop({ rotate: 90 }), photo);
  assert.deepEqual([right.width, right.height], [300, 400]);
  // Output corners in order top-left, top-right, bottom-left, bottom-right.
  assertCorners(right, [BL, TL, BR, TR]);

  const upsideDown = cropView(crop({ rotate: 180 }), photo);
  assert.deepEqual([upsideDown.width, upsideDown.height], [400, 300]);
  assertCorners(upsideDown, [BR, BL, TR, TL]);

  const left = cropView(crop({ rotate: 270 }), photo);
  assert.deepEqual([left.width, left.height], [300, 400]);
  assertCorners(left, [TR, BR, TL, BL]);
});

test("flips mirror the photo", () => {
  assertCorners(cropView(crop({ flipX: true }), photo), [TR, TL, BR, BL]);
  assertCorners(cropView(crop({ flipY: true }), photo), [BL, BR, TL, TR]);
  // Mirrored first, then turned.
  assertCorners(cropView(crop({ flipX: true, rotate: 90 }), photo), [BR, TR, BL, TL]);
});

test("four quarter turns, or two of the same flip, come back to the start", () => {
  let c = crop({ x: 0.1, y: 0.2, width: 0.3, height: 0.4, straighten: 3 });
  const start = c;
  for (let i = 0; i < 4; i += 1) c = rotateCrop(c, 1, photo);
  assert.deepEqual(c, start);
  assert.deepEqual(rotateCrop(rotateCrop(start, 1, photo), -1, photo), start);
  assert.deepEqual(flipCrop(flipCrop(start, "x"), "x"), start);
  assert.deepEqual(flipCrop(flipCrop(start, "y"), "y"), start);
});

test("the crop box turns and flips with the picture, keeping the same part of the photo", () => {
  const start = crop({ x: 0.1, y: 0.2, width: 0.3, height: 0.4 });
  const before = corners(cropView(start, photo));

  const turned = rotateCrop(start, 1, photo);
  assert.equal(turned.rotate, 90);
  const afterTurn = corners(cropView(turned, photo));
  // What was top-left is now top-right, and so on round the clock.
  near(afterTurn[1], before[0]);
  near(afterTurn[3], before[1]);
  near(afterTurn[0], before[2]);
  near(afterTurn[2], before[3]);

  const back = rotateCrop(start, -1, photo);
  assert.equal(back.rotate, 270);
  const afterBack = corners(cropView(back, photo));
  near(afterBack[2], before[0]);
  near(afterBack[0], before[1]);

  const mirrored = corners(cropView(flipCrop(start, "x"), photo));
  near(mirrored[1], before[0]);
  near(mirrored[0], before[1]);
  near(mirrored[3], before[2]);

  // A left-right flip of a sideways picture is the photo's top-bottom flip.
  const sidewaysFlip = flipCrop(crop({ rotate: 90 }), "x");
  assert.equal(sidewaysFlip.flipY, true);
  assert.equal(sidewaysFlip.flipX, false);
  assertCorners(cropView(sidewaysFlip, photo), [TL, BL, TR, BR]);
  assert.equal(flipCrop(crop({ straighten: 4 }), "y").straighten, -4);
});

test("a straightened photo is enlarged just enough to fill its frame", () => {
  assert.equal(coverScale(photo, 0), 1);
  near([coverScale(photo, 10)], [coverScale(photo, -10)]);
  assert.ok(coverScale(photo, 10) > 1);
  for (const rotate of [0, 90, 180, 270]) {
    for (const straighten of [-15, -7.5, -0.5, 0.5, 3, 15]) {
      for (const flipX of [false, true]) {
        const full = cropView(crop({ rotate, straighten, flipX }), photo, { full: true });
        assert.deepEqual([full.width, full.height], rotate % 180 ? [300, 400] : [400, 300]);
        const points = corners(full);
        // No corner outside the photo, and at least one right on its edge.
        for (const [u, v] of points) assert.ok(u >= -1e-9 && u <= 1 + 1e-9 && v >= -1e-9 && v <= 1 + 1e-9, `${u},${v} is outside`);
        const touching = points.flat().some((value) => Math.abs(value) < 1e-9 || Math.abs(value - 1) < 1e-9);
        assert.ok(touching, "the frame is enlarged more than it needs to be");
        assert.ok(full.photoScale > 1);
      }
    }
  }
});

test("any crop box on a straightened photo stays inside the photo", () => {
  let seed = 11;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 300; i += 1) {
    const c = crop({
      x: next(),
      y: next(),
      width: next(),
      height: next(),
      rotate: Math.floor(next() * 4) * 90,
      flipX: next() > 0.5,
      flipY: next() > 0.5,
      straighten: (next() * 2 - 1) * 15,
    });
    const view = cropView(c, { width: 1200, height: 1600 });
    assert.ok(view.width >= 1 && view.height >= 1);
    assert.ok(view.width <= 1600 && view.height <= 1600);
    for (const [u, v] of corners(view)) assert.ok(u >= -1e-9 && u <= 1 + 1e-9 && v >= -1e-9 && v <= 1 + 1e-9);
  }
});

test("straightening shrinks the output by the enlargement, so pixels stay 1:1", () => {
  const c = crop({ straighten: 10 });
  const view = cropView(c, photo);
  const scale = coverScale(photo, 10);
  assert.equal(view.width, Math.round(400 / scale));
  assert.equal(view.height, Math.round(300 / scale));
  assert.equal(view.photoScale, 1);
  // The centre of the output is the centre of the photo.
  near(apply(view.uvMatrix, 0.5, 0.5), [0.5, 0.5]);
  // Tilted clockwise: moving right in the output moves up in the photo.
  assert.ok(apply(view.uvMatrix, 1, 0.5)[1] < 0.5);
});

test("the preview and the full-size export use the same matrix", () => {
  const c = crop({ x: 0.25, y: 0.25, width: 0.5, height: 0.5, rotate: 90, flipX: true, straighten: -6 });
  const small = cropView(c, { width: 800, height: 600 });
  const large = cropView(c, { width: 4000, height: 3000 });
  near(small.uvMatrix, large.uvMatrix, 1e-9);
  assert.ok(Math.abs(large.width / small.width - 5) < 0.02);
});

test("ratio choices", () => {
  assert.equal(ratioValue(crop({ ratio: "free" }), photo), null);
  assert.equal(ratioValue(crop({ ratio: "original" }), photo), 400 / 300);
  assert.equal(ratioValue(crop({ ratio: "original", rotate: 90 }), photo), 300 / 400);
  assert.equal(ratioValue(crop({ ratio: "4:5" }), photo), 0.8);
  assert.equal(boxAspect(crop({ ratio: "free" }), photo), null);
  near([boxAspect(crop({ ratio: "original" }), photo)], [1]);
  near([boxAspect(crop({ ratio: "1:1" }), photo)], [0.75]);
  assert.deepEqual(frameSize(crop({ rotate: 270 }), photo), { width: 300, height: 400 });
});

test("choosing a ratio gives the largest box of that shape, in exact pixels", () => {
  for (const [ratio, width, height] of [["1:1", 300, 300], ["4:5", 240, 300], ["3:4", 225, 300], ["9:16", 169, 300], ["16:9", 400, 225], ["original", 400, 300]]) {
    const c = crop({ ratio });
    const fitted = normalizeCrop({ ...c, ...fitRatio(c, boxAspect(c, photo)) });
    const view = cropView(fitted, photo);
    assert.deepEqual([view.width, view.height], [width, height], ratio);
  }
  // It stays centred on where the box was, as far as the frame allows.
  const corner = fitRatio({ x: 0.8, y: 0, width: 0.2, height: 0.2 }, 0.75);
  near([corner.x, corner.y, corner.width, corner.height], [0.25, 0, 0.75, 1], 1e-6);
  // Inside a given box instead of the frame.
  const inside = fitRatio({ x: 0.2, y: 0.2, width: 0.4, height: 0.4 }, 2, { x: 0.2, y: 0.2, width: 0.4, height: 0.4 });
  near([inside.x, inside.y, inside.width, inside.height], [0.2, 0.3, 0.4, 0.2], 1e-6);
});

test("turning a locked box keeps a sensible lock", () => {
  const wide = normalizeCrop({ ...crop({ ratio: "16:9" }), ...fitRatio(NEUTRAL_CROP, boxAspect(crop({ ratio: "16:9" }), photo)) });
  const turned = rotateCrop(wide, 1, photo);
  assert.equal(turned.ratio, "9:16");
  assert.deepEqual([cropView(turned, photo).width, cropView(turned, photo).height], [225, 400]);

  const portrait = normalizeCrop({ ...crop({ ratio: "4:5" }), ...fitRatio(NEUTRAL_CROP, boxAspect(crop({ ratio: "4:5" }), photo)) });
  const refit = rotateCrop(portrait, 1, photo);
  assert.equal(refit.ratio, "4:5");
  const view = cropView(refit, photo);
  assert.ok(Math.abs(view.width / view.height - 0.8) < 0.01);
});

test("moving the box stops at the frame", () => {
  const rect = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };
  assert.deepEqual(moveCrop(rect, 0.1, -0.1), { x: 0.3, y: 0.1, width: 0.5, height: 0.5 });
  assert.deepEqual(moveCrop(rect, 9, -9), { x: 0.5, y: 0, width: 0.5, height: 0.5 });
});

test("dragging edges and corners freely", () => {
  const rect = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };
  assert.deepEqual(resizeCrop(rect, "e", 0.1, 0.3), { x: 0.2, y: 0.2, width: 0.6, height: 0.5 });
  assert.deepEqual(resizeCrop(rect, "nw", -0.1, 0.1), { x: 0.1, y: 0.3, width: 0.6, height: 0.4 });
  // Stops at the frame and at the smallest size.
  assert.deepEqual(resizeCrop(rect, "se", 9, 9), { x: 0.2, y: 0.2, width: 0.8, height: 0.8 });
  assert.deepEqual(resizeCrop(rect, "w", 9, 0), { x: 0.65, y: 0.2, width: MIN_CROP_SIDE, height: 0.5 });
  assert.deepEqual(resizeCrop(rect, "n", 0, -9), { x: 0.2, y: 0, width: 0.5, height: 0.7 });
});

test("dragging with a locked ratio keeps the shape and the opposite anchor", () => {
  const rect = { x: 0.2, y: 0.2, width: 0.4, height: 0.2 };
  const aspect = 2;
  const corner = resizeCrop(rect, "se", 0.1, 0, { aspect });
  near([corner.x, corner.y, corner.width, corner.height], [0.2, 0.2, 0.5, 0.25], 1e-6);
  const topLeft = resizeCrop(rect, "nw", -0.1, 0, { aspect });
  near([topLeft.x + topLeft.width, topLeft.y + topLeft.height, topLeft.width, topLeft.height], [0.6, 0.4, 0.5, 0.25], 1e-6);
  // An edge grows from the middle of the opposite edge.
  const edge = resizeCrop(rect, "e", 0.2, 0, { aspect });
  near([edge.x, edge.y, edge.width, edge.height], [0.2, 0.15, 0.6, 0.3], 1e-6);
  const bottom = resizeCrop(rect, "s", 0, 0.1, { aspect });
  near([bottom.x, bottom.y, bottom.width, bottom.height], [0.1, 0.2, 0.6, 0.3], 1e-6);
  // However far the drag goes, the box stays in the frame and in shape.
  for (const handle of ["n", "s", "e", "w", "nw", "ne", "sw", "se"]) {
    for (const [dx, dy] of [[9, 9], [-9, -9], [9, -9], [-9, 9]]) {
      const next = resizeCrop(rect, handle, dx, dy, { aspect });
      assert.ok(next.x >= 0 && next.y >= 0 && next.x + next.width <= 1 + 1e-6 && next.y + next.height <= 1 + 1e-6, `${handle} left the frame`);
      assert.ok(Math.abs(next.width / next.height - aspect) < 1e-3, `${handle} lost its shape`);
    }
  }
});
