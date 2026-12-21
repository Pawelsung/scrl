import test from "node:test";
import assert from "node:assert/strict";
import { MAX_WARP_OPS, OP_HEAD, OP_PUSH, OP_SQUEEZE, OP_STRETCH, SQUEEZE_FLAT, SQUEEZE_REACH, buildWarpOps, combineWarpOps, packWarpOps, stretchPoint, stretchRow, warpPoint, warpPointKeepingBackground } from "../src/retouch/face/geometry.js";
import { ARM_MAX, HEIGHT_MAX, HEIGHT_ROOM, LEG_MAX, SHOULDER_MAX, WAIST_MAX, bodyParts, buildBodyOps, limbHalfWidth, measureBody, personTop } from "../src/retouch/body/geometry.js";
import { ANKLE, ELBOW, HEEL, HIP, KNEE, LANDMARK_COUNT, NOSE, SHOULDER, TOE, WRIST } from "../src/retouch/body/landmarks.js";
import { BODY_FIELDS, NEUTRAL_BODY, NEUTRAL_PARAMS, isNeutralParams, normalizeParams } from "../src/retouch/engine/params.js";

// A made-up person standing upright in a 3:4 photo, as fractions of the photo.
const ASPECT = 0.75;
const POSE = {
  [NOSE]: [0.5, 0.2],
  [SHOULDER[0]]: [0.4, 0.3], [SHOULDER[1]]: [0.6, 0.3],
  [ELBOW[0]]: [0.36, 0.42], [ELBOW[1]]: [0.64, 0.42],
  [WRIST[0]]: [0.35, 0.53], [WRIST[1]]: [0.65, 0.53],
  [HIP[0]]: [0.44, 0.55], [HIP[1]]: [0.56, 0.55],
  [KNEE[0]]: [0.44, 0.72], [KNEE[1]]: [0.56, 0.72],
  [ANKLE[0]]: [0.44, 0.88], [ANKLE[1]]: [0.56, 0.88],
  [HEEL[0]]: [0.44, 0.9], [HEEL[1]]: [0.56, 0.9],
  [TOE[0]]: [0.43, 0.91], [TOE[1]]: [0.57, 0.91],
};
function fakePose(hide = []) {
  const points = Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0.5, y: 0.2, visibility: 0.9 }));
  for (const [index, [x, y]] of Object.entries(POSE)) points[index] = { x, y, visibility: hide.includes(Number(index)) ? 0.1 : 0.9 };
  return points;
}
const P = (index) => ({ x: POSE[index][0] * ASPECT, y: POSE[index][1] });
const body = measureBody(fakePose(), ASPECT);
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test("a body is measured in photo units", () => {
  assert.ok(near(body.unit, 0.25));
  assert.equal(body.arms.length, 4);
  assert.equal(body.legs.length, 4);
  assert.ok(body.waist && body.shoulders && body.stretch);
  assert.ok(near(body.shoulders.width, 0.2 * ASPECT));
  assert.ok(near(body.stretch.from, 0.55));
  // The soles: just below the lowest foot point.
  assert.ok(body.stretch.to > 0.91 && body.stretch.to < 0.93);
  // Above the head, with room to spare: the nose is at 0.2.
  assert.ok(body.stretch.top > 0.05 && body.stretch.top < 0.12);
  assert.deepEqual(bodyParts([body]), { height: true, waist: true, arm: true, leg: true, shoulder: true });
});

test("parts that cannot be seen are left out", () => {
  // A half-length selfie: nothing below the chest is in the photo.
  const selfie = measureBody(fakePose([...ELBOW, ...WRIST, ...HIP, ...KNEE, ...ANKLE, ...HEEL, ...TOE]), ASPECT);
  assert.deepEqual(bodyParts([selfie]), { height: false, waist: false, arm: false, leg: false, shoulder: true });
  assert.deepEqual(buildBodyOps([selfie], { height: 100, waist: 100, arm: 100, leg: 100 }), []);
  // A point outside the photo does not count even when the model is sure of it.
  const outside = fakePose();
  outside[HIP[0]] = { x: 0.44, y: 1.2, visibility: 0.9 };
  assert.equal(measureBody(outside, ASPECT).waist, null);
  // Nothing at all to go by.
  assert.equal(measureBody(fakePose(Object.keys(POSE).map(Number)), ASPECT), null);
  assert.deepEqual(bodyParts([]), { height: false, waist: false, arm: false, leg: false, shoulder: false });
  // Seen from the side, the shoulders cannot be widened.
  const side = fakePose();
  side[SHOULDER[0]] = { x: 0.49, y: 0.3, visibility: 0.9 };
  side[SHOULDER[1]] = { x: 0.51, y: 0.3, visibility: 0.9 };
  assert.equal(measureBody(side, ASPECT).shoulders, null);
});

test("sliders at zero, or no body, give no warp at all", () => {
  assert.deepEqual(buildBodyOps([body], NEUTRAL_BODY), []);
  assert.deepEqual(buildBodyOps([body], null), []);
  assert.deepEqual(buildBodyOps([], { waist: 100 }), []);
  assert.deepEqual(buildBodyOps(null, { waist: 100 }), []);
  assert.deepEqual(combineWarpOps([], []), []);
  assert.deepEqual(warpPoint({ x: 0.3, y: 0.6 }, combineWarpOps(buildBodyOps([body], NEUTRAL_BODY), [])), { x: 0.3, y: 0.6 });
});

test("body params are part of the retouch params", () => {
  assert.deepEqual(NEUTRAL_PARAMS.body, { height: 0, waist: 0, arm: 0, leg: 0, shoulder: 0 });
  assert.deepEqual(normalizeParams({}).body, NEUTRAL_PARAMS.body);
  assert.deepEqual(normalizeParams({ body: { height: 250, waist: -5, arm: "40", leg: 12.4, shoulder: -300, extra: 9 } }).body, { height: 100, waist: 0, arm: 40, leg: 12, shoulder: -100 });
  assert.equal(isNeutralParams(NEUTRAL_PARAMS), true);
  for (const field of BODY_FIELDS) assert.equal(isNeutralParams({ ...NEUTRAL_PARAMS, body: { ...NEUTRAL_BODY, [field.id]: field.min || 1 } }), false, field.id);
});

test("slimming a leg draws both its sides towards its middle line, within limits", () => {
  const ops = buildBodyOps([body], { leg: 100 });
  assert.equal(ops.length, 4);
  for (const op of ops) {
    assert.equal(op.type, OP_SQUEEZE);
    assert.ok(near(op.k, LEG_MAX));
    assert.ok(op.fade > 0);
  }
  const thigh = body.legs.find((part) => part.kind === "thigh");
  const mid = { x: (thigh.a.x + thigh.b.x) / 2, y: (thigh.a.y + thigh.b.y) / 2 };
  // The thigh runs straight down here, so its sides are to the left and right.
  // (One thigh on its own: the other one's squeeze reaches this far too.)
  const one = ops.filter((op) => op.x === thigh.a.x && op.y === thigh.a.y);
  assert.equal(one.length, 1);
  const edge = thigh.half;
  const left = warpPoint({ x: mid.x - edge, y: mid.y }, one);
  const right = warpPoint({ x: mid.x + edge, y: mid.y }, one);
  // An output pixel on the edge is read from further out: the edge moved in.
  assert.ok(left.x < mid.x - edge && right.x > mid.x + edge);
  assert.ok(near(left.y, mid.y) && near(right.y, mid.y));
  // Each edge moves in by 12% of the half-width: the leg is 12% narrower,
  // evenly (a point halfway out moves half as far).
  const moved = right.x - (mid.x + edge);
  assert.ok(near(moved, edge * LEG_MAX, 1e-9));
  assert.ok(near(warpPoint({ x: mid.x + edge / 2, y: mid.y }, one).x - (mid.x + edge / 2), moved / 2, 1e-9));
  // What is beside the leg moves along with its edge, without being stretched...
  for (const out of [1.5, 2.5, SQUEEZE_FLAT]) assert.ok(near(warpPoint({ x: mid.x + edge * out, y: mid.y }, one).x - (mid.x + edge * out), moved, 1e-9));
  // ...and further out the move fades to nothing.
  const fading = warpPoint({ x: mid.x + edge * 5, y: mid.y }, one).x - (mid.x + edge * 5);
  assert.ok(fading > 0 && fading < moved);
  // The middle line itself does not move, nor anything beyond the reach.
  assert.deepEqual(warpPoint(mid, one), mid);
  const far = { x: mid.x - thigh.half * SQUEEZE_REACH - 0.001, y: mid.y };
  assert.deepEqual(warpPoint(far, one), far);
  // Half the slider, half the move.
  const half = warpPoint({ x: mid.x + edge, y: mid.y }, buildBodyOps([body], { leg: 50 }).filter((op) => op.x === thigh.a.x && op.y === thigh.a.y));
  assert.ok(near(half.x - (mid.x + edge), moved / 2, 1e-6));
  // The upper body is left alone.
  const chest = { x: 0.5 * ASPECT, y: 0.35 };
  assert.deepEqual(warpPoint(chest, ops), chest);
});

test("a squeeze never folds the picture over", () => {
  // Along a line across the limb, the source position keeps increasing.
  for (const sliders of [{ leg: 100 }, { arm: 100 }, { waist: 100 }, { leg: 100, arm: 100, waist: 100, shoulder: -100 }, { shoulder: 100 }]) {
    const ops = buildBodyOps([body], sliders);
    for (const y of [0.33, 0.4, 0.5, 0.6, 0.72, 0.8]) {
      let last = -Infinity;
      for (let x = 0; x <= ASPECT; x += 0.002) {
        const from = warpPoint({ x, y }, ops).x;
        assert.ok(from > last, `${JSON.stringify(sliders)} at ${x},${y}`);
        last = from;
      }
    }
  }
});

test("a squeeze fades out around the ends of its line", () => {
  const op = { type: OP_SQUEEZE, x: 0.3, y: 0.4, bx: 0.3, by: 0.6, radius: 0.1, k: 0.2, fade: 0.2 };
  const pull = (y) => warpPoint({ x: 0.35, y }, [op]).x - 0.35;
  const full = pull(0.5);
  assert.ok(near(full, 0.05 * 0.2));
  // Half strength at either end, nothing a fifth of the length beyond it.
  assert.ok(near(pull(0.4), full / 2) && near(pull(0.6), full / 2));
  assert.equal(pull(0.36), 0);
  assert.equal(pull(0.64), 0);
  assert.ok(pull(0.38) > 0 && pull(0.38) < full / 2);
  // Two squeezes meeting end to end add up to one full squeeze at the joint.
  const next = { ...op, y: 0.6, by: 0.8 };
  assert.ok(near(warpPoint({ x: 0.35, y: 0.6 }, [op, next]).x - 0.35, full));
});

test("arms and waist are squeezed, shoulders pushed", () => {
  const arms = buildBodyOps([body], { arm: 100 });
  assert.equal(arms.length, 4);
  assert.ok(arms.every((op) => op.type === OP_SQUEEZE && near(op.k, ARM_MAX)));
  // The arm starts below the shoulder joint, so the joint itself stays put.
  assert.deepEqual(warpPoint(P(SHOULDER[0]), arms), P(SHOULDER[0]));

  const waist = buildBodyOps([body], { waist: 100 });
  assert.equal(waist.length, 1);
  assert.ok(near(waist[0].k, WAIST_MAX));
  const y = 0.3 + 0.25 * 0.7; // where the waist is squeezed hardest
  const side = { x: 0.5 * ASPECT + body.waist.half, y };
  assert.ok(warpPoint(side, waist).x > side.x);
  assert.ok(warpPoint({ x: 0.5 * ASPECT - body.waist.half, y }, waist).x < 0.5 * ASPECT - body.waist.half);
  // The shoulder line is above the squeeze.
  assert.deepEqual(warpPoint({ x: side.x, y: 0.3 }, waist), { x: side.x, y: 0.3 });

  for (const value of [100, -100]) {
    const ops = buildBodyOps([body], { shoulder: value });
    assert.equal(ops.length, 2);
    for (const op of ops) {
      assert.equal(op.type, OP_PUSH);
      assert.ok(near(Math.hypot(op.dx, op.dy), SHOULDER_MAX * body.shoulders.width));
      // Wider pushes away from the middle, narrower towards it.
      assert.equal(Math.sign(op.dx), Math.sign(op.x - 0.5 * ASPECT) * Math.sign(value));
    }
  }
});

test("增高 stretches the rows from hips to soles and keeps the photo's edges", () => {
  const ops = buildBodyOps([body], { height: 100 });
  assert.equal(ops.length, 1);
  const [op] = ops;
  assert.equal(op.type, OP_STRETCH);
  const { top, from, to } = body.stretch;
  const grow = op.up + op.down;
  assert.ok(near(grow, HEIGHT_MAX * (to - from)));
  assert.ok(grow <= (top + 1 - to) * HEIGHT_ROOM);
  // Head room and foot room give in the same proportion.
  assert.ok(near(op.up / top, op.down / (1 - to)));
  // The edges of the photo stay put, and the map never runs backwards.
  assert.equal(stretchRow(0, op), 0);
  assert.equal(stretchRow(1, op), 1);
  let last = -1;
  for (let y = 0; y <= 1.0001; y += 0.001) {
    const source = stretchRow(Math.min(1, y), op);
    assert.ok(source >= last);
    last = source;
  }
  // The hips are drawn higher, the soles lower, the legs 10% longer.
  assert.ok(near(stretchRow(from - op.up, op), from));
  assert.ok(near(stretchRow(to + op.down, op), to));
  assert.ok(near((to + op.down - (from - op.up)) / (to - from), 1 + HEIGHT_MAX));
  // Everything between the top of the head and the hips just moves up.
  assert.ok(near(stretchRow(0.3, op), 0.3 + op.up));
  // Whole rows move: x never changes, whatever the column.
  for (const x of [0, 0.2, 0.7]) assert.equal(warpPoint({ x, y: 0.7 }, ops).x, x);
  assert.ok(near(warpPoint({ x: 0.01, y: 0.7 }, ops).y, warpPoint({ x: 0.7, y: 0.7 }, ops).y));
});

test("增高 is limited by the room in the photo and needs an upright person", () => {
  // Feet near the bottom edge, head near the top: little room, less stretch.
  const tight = fakePose();
  for (const index of [...Object.keys(POSE)].map(Number)) tight[index] = { ...tight[index], y: 0.06 + (POSE[index][1] - 0.2) * 1.28 };
  const cramped = measureBody(tight, ASPECT);
  assert.ok(cramped.stretch);
  const [op] = buildBodyOps([cramped], { height: 100 });
  const room = cramped.stretch.top + 1 - cramped.stretch.to;
  assert.ok(near(op.up + op.down, room * HEIGHT_ROOM));
  assert.ok(op.up + op.down < HEIGHT_MAX * (cramped.stretch.to - cramped.stretch.from));
  // Lying down: no stretch.
  const lying = fakePose();
  for (const index of Object.keys(POSE).map(Number)) lying[index] = { x: POSE[index][1], y: POSE[index][0], visibility: 0.9 };
  assert.equal(measureBody(lying, 1).stretch, null);
  // Legs cut off by the bottom edge: the stretch runs to the edge.
  const cut = measureBody(fakePose([...ANKLE, ...HEEL, ...TOE]), ASPECT);
  assert.equal(cut.stretch.to, 1);
  assert.equal(buildBodyOps([cut], { height: 100 })[0].down, 0);
});

test("the stretch comes first and the other operations follow the moved rows", () => {
  const sliders = { height: 100, leg: 100 };
  const ops = combineWarpOps(buildBodyOps([body], sliders), []);
  assert.equal(ops[0].type, OP_STRETCH);
  const squeezes = ops.filter((op) => op.type === OP_SQUEEZE);
  // An output pixel is first taken back through the stretch, and the squeeze
  // is worked out there: the result equals doing the two one after the other.
  const p = { x: 0.44 * ASPECT + 0.02, y: 0.6 };
  const base = stretchPoint(p, ops);
  assert.ok(base.y > p.y);
  assert.deepEqual(warpPoint(p, ops), warpPoint(base, squeezes));
  // combineWarpOps moves a stretch to the front wherever it was.
  const face = [{ type: OP_PUSH, x: 0.3, y: 0.2, radius: 0.1, dx: 0.01, dy: 0 }];
  const mixed = combineWarpOps([...squeezes, ops[0]], face);
  assert.equal(mixed[0].type, OP_STRETCH);
  assert.equal(mixed.length, squeezes.length + 2);
  assert.deepEqual(mixed[mixed.length - 1], face[0]);
});

test("body and face operations together stay within the shader's limit", () => {
  const two = buildBodyOps([body, body], { height: 100, waist: 100, arm: 100, leg: 100, shoulder: 100 });
  assert.equal(two.length, 1 + 2 * 11);
  const manyFaceOps = Array.from({ length: 70 }, (_, i) => ({ type: OP_PUSH, x: i / 100, y: 0.2, radius: 0.05, dx: 0.001, dy: 0 }));
  const all = combineWarpOps(two, manyFaceOps);
  assert.equal(all.length, MAX_WARP_OPS);
  // Every body operation survives; the last face operations are dropped.
  assert.deepEqual(all.slice(0, two.length), two);
  const packed = packWarpOps(all);
  assert.equal(packed.count, MAX_WARP_OPS);
  // Stretch: top, from, to, type / up, down. Squeeze: a, radius, type / b, k, fade.
  assert.deepEqual([...packed.a.slice(0, 4)], [two[0].top, two[0].from, two[0].to, OP_STRETCH].map(Math.fround));
  assert.deepEqual([...packed.b.slice(0, 4)], [two[0].up, two[0].down, 0, 0].map(Math.fround));
  assert.deepEqual([...packed.a.slice(4, 8)], [two[1].x, two[1].y, two[1].radius, OP_SQUEEZE].map(Math.fround));
  assert.deepEqual([...packed.b.slice(4, 8)], [two[1].bx, two[1].by, two[1].k, two[1].fade].map(Math.fround));
  // Face-only lists are packed as before.
  assert.deepEqual(combineWarpOps([], buildWarpOps([], { slim: 100 })), []);
});

test("the background beside a slimmed leg stays where it was", () => {
  const ops = buildBodyOps([body], { leg: 100 });
  const thigh = body.legs.find((part) => part.kind === "thigh");
  const mid = { x: (thigh.a.x + thigh.b.x) / 2, y: (thigh.a.y + thigh.b.y) / 2 };
  // A person mask: the leg is a hard-edged strip, everything else background.
  const personAt = (p) => (Math.abs(p.x - mid.x) <= thigh.half ? 1 : 0);
  // Outside the leg, inside the squeeze's reach: plain warp moves it, the kept one does not.
  const outside = { x: mid.x + thigh.half * 1.5, y: mid.y };
  assert.ok(warpPoint(outside, ops).x !== outside.x);
  assert.deepEqual(warpPointKeepingBackground(outside, ops, personAt), outside);
  // Inside the leg the person still moves.
  const inside = { x: mid.x + thigh.half * 0.8, y: mid.y };
  assert.deepEqual(warpPointKeepingBackground(inside, ops, personAt), warpPoint(inside, ops));
  // The stretch is not held back by the mask: rows move, background included.
  const tall = buildBodyOps([body], { height: 100 });
  const ground = { x: 0.02, y: 0.7 };
  assert.deepEqual(warpPointKeepingBackground(ground, tall, () => 0), warpPoint(ground, tall));
  assert.ok(warpPoint(ground, tall).y !== ground.y);
  // With small head as well: it is worked out at the stretched position and
  // added on top, mask or no mask.
  const lifted = warpPoint(ground, tall);
  const head = { type: OP_HEAD, x: lifted.x - 0.01, y: lifted.y, a: 0.1, b: 0.1, angle: 0, k: 0.5 };
  const both = warpPointKeepingBackground(ground, [...tall, head], () => 0);
  assert.ok(near(both.x, ground.x + 0.005) && near(both.y, lifted.y));
});

test("limb widths and the top of the head are read off the person mask", () => {
  // A vertical limb 0.06 wide, centred on x = 0.3.
  const strip = (p) => (Math.abs(p.x - 0.3) <= 0.03 ? 1 : 0);
  const a = { x: 0.3, y: 0.2 };
  const b = { x: 0.3, y: 0.6 };
  assert.ok(Math.abs(limbHalfWidth(strip, a, b, 0.04) - 0.03) <= 0.004 + 1e-9);
  // Without a mask, or with the limb lost inside a bigger shape, the estimate stands.
  assert.equal(limbHalfWidth(null, a, b, 0.04), 0.04);
  assert.equal(limbHalfWidth(() => 1, a, b, 0.04), 0.04);
  // A wildly different reading is kept within limits of the estimate.
  assert.ok(near(limbHalfWidth(() => 0, a, b, 0.04), 0.024));
  // One side against the body: the free side decides.
  const against = (p) => (p.x >= 0.27 ? 1 : 0);
  assert.ok(Math.abs(limbHalfWidth(against, a, b, 0.04) - 0.03) <= 0.004 + 1e-9);
  // A head that ends at y = 0.1.
  const head = (p) => (p.y >= 0.1 && Math.abs(p.x - 0.4) < 0.1 ? 1 : 0);
  assert.ok(Math.abs(personTop(head, 0.3, 0.5, 0.3) - 0.1) <= 0.005 + 1e-9);
  // With the mask, the stretch's top is no lower than the mask's top.
  const tallHair = (p) => (p.y >= 0.04 ? 1 : 0);
  const measured = measureBody(fakePose(), ASPECT, tallHair);
  assert.ok(measured.stretch.top < body.stretch.top);
});
