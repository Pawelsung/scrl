import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_BRUSH,
  DEFAULT_DOODLE_COLOR,
  MAX_STROKES,
  MAX_STROKE_POINTS,
  appendPoint,
  blurRadius,
  boxBlur,
  brushWidth,
  effectPlan,
  eraserTouches,
  finishStroke,
  limitPoints,
  mosaicCell,
  normalizeStrokes,
  simplifyPoints,
  strokeBounds,
  strokeBox,
} from "../src/retouch/brushes.js";
import { photoToSurface } from "../src/retouch/overlays.js";
import { cropView, flipCrop, rotateCrop } from "../src/retouch/cropMath.js";
import { NEUTRAL_PARAMS, isNeutralParams, normalizeParams } from "../src/retouch/engine/params.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);
const line = (tool = "doodle", extra = {}) => ({ tool, size: 0.02, points: [0.1, 0.1, 0.5, 0.5], ...extra });

test("normalizeStrokes keeps valid strokes and drops the rest", () => {
  assert.deepEqual(normalizeStrokes(null), []);
  assert.deepEqual(normalizeStrokes("x"), []);
  const clean = normalizeStrokes([
    line("mosaic", { strength: 250 }),
    line("blur"),
    line("doodle", { color: "#ABCDEF" }),
    line("erase", { color: "#ff0000", strength: 3 }),
    line("spray"),
    { tool: "doodle", size: 0.02, points: [0.3] },
    { tool: "doodle", size: 0.02, points: [NaN, 0.2, "x", 1] },
    { tool: "doodle", size: 0.02 },
    null,
  ]);
  assert.equal(clean.length, 4);
  assert.deepEqual(clean[0], { tool: "mosaic", size: 0.02, strength: 100, points: [0.1, 0.1, 0.5, 0.5] });
  assert.equal(clean[1].strength, 40);
  assert.equal(clean[2].color, "#abcdef");
  // An eraser has neither a colour nor a strength.
  assert.deepEqual(Object.keys(clean[3]), ["tool", "size", "points"]);
});

test("normalizeStrokes clamps sizes and points, and rounds points", () => {
  const [stroke] = normalizeStrokes([{ tool: "doodle", size: 5, color: "red", points: [0.123456, -7, 99, 0.5, Infinity, 0.5] }]);
  assert.equal(stroke.size, 0.3);
  assert.equal(stroke.color, DEFAULT_DOODLE_COLOR);
  assert.deepEqual(stroke.points, [0.1235, -1, 9, 0.5]);
  const [thin] = normalizeStrokes([{ tool: "doodle", size: -1, points: [0, 0] }]);
  near(thin.size, brushWidth("doodle", 30), 1e-4);
});

test("normalizeStrokes hands a stroke it already cleaned back as it is", () => {
  const first = normalizeStrokes([line("mosaic")]);
  const second = normalizeStrokes([...first, line("doodle")]);
  assert.equal(second[0], first[0]);
  assert.ok(Object.isFrozen(first[0]) && Object.isFrozen(first[0].points));
  // And so do the params built from them.
  const params = normalizeParams({ strokes: second });
  assert.equal(params.strokes[0], first[0]);
  assert.equal(normalizeParams(params).strokes[1], second[1]);
});

test("normalizeStrokes caps the number of strokes and of points", () => {
  const many = Array.from({ length: MAX_STROKES + 5 }, (_, i) => line("doodle", { points: [i / 1000, 0, 0.5, 0.5] }));
  const clean = normalizeStrokes(many);
  assert.equal(clean.length, MAX_STROKES);
  assert.equal(clean[0].points[0], 0.005);
  const long = [];
  for (let i = 0; i < 2000; i += 1) long.push(i / 2000, (i % 2) * 0.1);
  const [stroke] = normalizeStrokes([{ tool: "doodle", size: 0.01, points: long }]);
  assert.equal(stroke.points.length, MAX_STROKE_POINTS * 2);
  assert.deepEqual(stroke.points.slice(0, 2), [0, 0]);
  assert.deepEqual(stroke.points.slice(-2), [0.9995, 0.1]);
});

test("strokes and the frame are part of the params", () => {
  assert.deepEqual(normalizeParams(NEUTRAL_PARAMS).strokes, []);
  assert.deepEqual(normalizeParams({}).frame, { style: "none", size: 30, color: "#ffffff" });
  assert.equal(isNeutralParams(NEUTRAL_PARAMS), true);
  assert.equal(isNeutralParams({ strokes: [line()] }), false);
  assert.equal(isNeutralParams({ frame: { style: "white" } }), false);
  // A remembered width or colour with no border drawn changes nothing.
  assert.equal(isNeutralParams({ frame: { style: "none", size: 80, color: "#123456" } }), true);
});

test("brush sliders map onto photo fractions", () => {
  near(brushWidth("mosaic", 1), 0.01);
  near(brushWidth("mosaic", 100), 0.2);
  near(brushWidth("doodle", 1), 0.002);
  near(brushWidth("doodle", 100), 0.05);
  assert.ok(brushWidth("erase", 50) > brushWidth("erase", 49));
  near(brushWidth("mosaic", 999), 0.2);
  near(brushWidth("mosaic", undefined), brushWidth("mosaic", 30));
  near(mosaicCell(1), 0.006);
  near(mosaicCell(100), 0.05);
  near(blurRadius(1), 0.004);
  near(blurRadius(100), 0.04);
});

test("appendPoint skips points too close to the last", () => {
  const points = [];
  assert.equal(appendPoint(points, 0, 0, 0.01), true);
  assert.equal(appendPoint(points, 0.005, 0, 0.01), false);
  assert.equal(appendPoint(points, 0.02, 0, 0.01), true);
  assert.deepEqual(points, [0, 0, 0.02, 0]);
});

test("simplifyPoints drops points on a straight run and keeps corners", () => {
  const straight = [];
  for (let i = 0; i <= 50; i += 1) straight.push(i / 50, 0.3 + (i % 2) * 1e-5);
  assert.deepEqual(simplifyPoints(straight, 0.001), [0, 0.3, 1, 0.3]);
  const corner = [0, 0, 0.25, 0, 0.5, 0, 0.5, 0.25, 0.5, 0.5];
  assert.deepEqual(simplifyPoints(corner, 0.001), [0, 0, 0.5, 0, 0.5, 0.5]);
  // No tolerance, or two points: unchanged copies.
  assert.deepEqual(simplifyPoints(corner, 0), corner);
  assert.notEqual(simplifyPoints(corner, 0), corner);
  assert.deepEqual(simplifyPoints([0.1, 0.2], 1), [0.1, 0.2]);
  // A closed loop (ends at the same place) keeps its shape.
  const loop = [0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5, 0, 0];
  assert.deepEqual(simplifyPoints(loop, 0.001), loop);
});

test("limitPoints keeps both ends", () => {
  const points = [];
  for (let i = 0; i < 100; i += 1) points.push(i, -i);
  const cut = limitPoints(points, 10);
  assert.equal(cut.length, 20);
  assert.deepEqual(cut.slice(0, 2), [0, -0]);
  assert.deepEqual(cut.slice(-2), [99, -99]);
  assert.deepEqual(limitPoints([1, 2, 3, 4], 10), [1, 2, 3, 4]);
});

test("finishStroke builds a stroke from the brush setting", () => {
  const raw = [];
  for (let i = 0; i <= 400; i += 1) raw.push(0.2 + i / 1000, 0.5);
  const mosaic = finishStroke({ ...DEFAULT_BRUSH, tool: "mosaic", strengths: { mosaic: 70, blur: 10 } }, raw);
  assert.equal(mosaic.tool, "mosaic");
  assert.equal(mosaic.strength, 70);
  near(mosaic.size, brushWidth("mosaic", 30), 1e-4);
  assert.deepEqual(mosaic.points, [0.2, 0.5, 0.6, 0.5]);
  assert.equal("color" in mosaic, false);
  const doodle = finishStroke({ ...DEFAULT_BRUSH, tool: "doodle", color: "#00ff00" }, [0.3, 0.3]);
  assert.equal(doodle.color, "#00ff00");
  assert.deepEqual(doodle.points, [0.3, 0.3]);
  near(doodle.size, brushWidth("doodle", 20), 1e-4);
  assert.equal(finishStroke(DEFAULT_BRUSH, []), null);
});

test("strokeBox and eraserTouches", () => {
  const box = strokeBox({ tool: "doodle", size: 0.1, points: [0.2, 0.3, 0.6, 0.4] });
  near(box.left, 0.15);
  near(box.right, 0.65);
  near(box.top, 0.25);
  near(box.bottom, 0.45);
  const strokes = normalizeStrokes([line("mosaic"), line("erase", { points: [0.9, 0.9] })]);
  assert.equal(eraserTouches(strokes, { tool: "erase", size: 0.05, points: [0.3, 0.3] }), true);
  assert.equal(eraserTouches(strokes, { tool: "erase", size: 0.05, points: [0.9, 0.1] }), false);
  // Another eraser is nothing to rub out.
  assert.equal(eraserTouches(strokes, { tool: "erase", size: 0.05, points: [0.9, 0.9] }), false);
  assert.equal(eraserTouches([], { tool: "erase", size: 0.05, points: [0.3, 0.3] }), false);
});

test("strokeBounds is the stroke's pixel box, cut to the picture", () => {
  const stroke = { tool: "doodle", size: 0.1, points: [0.5, 0.5, 1, 0.5] };
  const region = { x: 0, y: 0, width: 1500, height: 1000 };
  const toSurface = photoToSurface(null, 1.5, 1500, 1000);
  // Exact to the pixel but for the rounding of the matrix.
  const about = (box, want) => {
    for (const key of ["x", "y", "width", "height"]) assert.ok(Math.abs(box[key] - want[key]) <= 1, `${key}: ${box[key]} is not ${want[key]}`);
  };
  about(strokeBounds(stroke, toSurface, region), { x: 449, y: 449, width: 602, height: 102 });
  // Shifted by a border, and cut at the picture's edge.
  const shifted = [...toSurface.slice(0, 4), toSurface[4] + 40, toSurface[5] + 40];
  const edge = { tool: "doodle", size: 0.1, points: [1.5, 0.5] };
  const cut = strokeBounds(edge, shifted, { x: 40, y: 40, width: 1500, height: 1000 });
  about(cut, { x: 1489, y: 489, width: 51, height: 102 });
  assert.equal(cut.x + cut.width, 1540);
  assert.equal(strokeBounds({ tool: "doodle", size: 0.01, points: [3, 0.5] }, toSurface, region), null);
});

test("a stroke stays on the same part of the photo through crop, turn and mirror", () => {
  const photo = { width: 1200, height: 800 };
  const aspect = 1.5;
  // A point at the photo's upper-left quarter.
  const at = [0.375, 0.25];
  const place = (crop) => {
    const view = cropView(crop, photo);
    const m = photoToSurface(view.uvMatrix, aspect, view.width, view.height);
    return [m[0] * at[0] + m[2] * at[1] + m[4], m[1] * at[0] + m[3] * at[1] + m[5], view.width, view.height];
  };
  let [x, y] = place({});
  near(x, 300, 1e-6);
  near(y, 200, 1e-6);
  // Cropped to the left half: same pixel, since the crop starts at the left edge.
  [x, y] = place({ x: 0, y: 0, width: 0.5, height: 1 });
  near(x, 300, 1e-6);
  near(y, 200, 1e-6);
  // Cropped from (25%, 25%): moved by the crop's corner.
  [x, y] = place({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
  near(x, 0, 1e-6);
  near(y, 0, 1e-6);
  // Turned right: the photo's left edge is now the top, its top the right.
  let w;
  let h;
  [x, y, w, h] = place(rotateCrop({}, 1, photo));
  assert.deepEqual([w, h], [800, 1200]);
  near(x, 800 - 200, 1e-6);
  near(y, 300, 1e-6);
  // Mirrored left-right.
  [x, y] = place(flipCrop({}, "x"));
  near(x, 1200 - 300, 1e-6);
  near(y, 200, 1e-6);
});

test("effectPlan gives the preview and the export the same blocks for their size", () => {
  const small = effectPlan("mosaic", 40, 1200, 800, 800);
  const large = effectPlan("mosaic", 40, 3600, 2400, 2400);
  assert.equal(small.cols, large.cols);
  assert.equal(small.rows, large.rows);
  assert.equal(small.smooth, false);
  assert.equal(small.radius, 0);
  near(1200 / small.cols, mosaicCell(40) * 800, 0.5);
  assert.notEqual(effectPlan("mosaic", 41, 1200, 800, 800).key, small.key);
  // A cropped picture keeps the block size of the whole photo.
  const cropped = effectPlan("mosaic", 40, 600, 400, 800);
  near(600 / cropped.cols, 1200 / small.cols, 0.5);
  // Blocks are never smaller than two pixels.
  assert.equal(effectPlan("mosaic", 1, 100, 100, 100).cols, 50);

  const blurSmall = effectPlan("blur", 60, 1200, 800, 800);
  const blurLarge = effectPlan("blur", 60, 3600, 2400, 2400);
  assert.deepEqual([blurSmall.cols, blurSmall.rows, blurSmall.radius], [blurLarge.cols, blurLarge.rows, blurLarge.radius]);
  assert.equal(blurSmall.smooth, true);
  assert.equal(blurSmall.radius, 3);
  // The blurred copy stays small however large the export.
  assert.ok(blurLarge.rows <= 750);
  assert.ok(effectPlan("blur", 1, 4096, 4096, 4096).rows <= 750);
});

test("boxBlur keeps a flat colour, spreads a dot and keeps its total", () => {
  const flat = new Uint8ClampedArray(5 * 4 * 4).fill(120);
  boxBlur(flat, 5, 4, 2);
  assert.ok(flat.every((value) => value === 120));

  const width = 21;
  const dot = new Float32Array(width * width * 4);
  const centre = (10 * width + 10) * 4;
  dot[centre] = 1000;
  boxBlur(dot, width, width, 2, 1);
  near(dot[centre], 1000 / 25, 1e-3);
  near(dot[(8 * width + 12) * 4], 1000 / 25, 1e-3);
  assert.equal(dot[(7 * width + 10) * 4], 0);
  let sum = 0;
  for (let i = 0; i < dot.length; i += 4) sum += dot[i];
  near(sum, 1000, 1e-2);
  // Other channels are untouched by a dot in the first.
  assert.equal(dot[centre + 1], 0);
  // No radius: nothing changes.
  const same = new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([...boxBlur(same, 2, 1, 0)], [1, 2, 3, 4, 5, 6, 7, 8]);
});
