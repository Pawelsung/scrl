import test from "node:test";
import assert from "node:assert/strict";
import { BIG_EYE_MAX, DOUBLE_CHIN_DROP, DOUBLE_CHIN_MAX, DOUBLE_CHIN_REACH, MAX_WARP_OPS, OP_PUSH, OP_SCALE, SLIM_MAX, SMALL_FACE_MAX, buildWarpOps, faceRegion, measureFace, packWarpOps, warpPoint } from "../src/retouch/face/geometry.js";
import { CHEEK_A, CHEEK_B, CHIN, EYE_A, EYE_B, FACE_OVAL, FOREHEAD, JAW_A, JAW_B, LANDMARK_COUNT, NOSE_TIP } from "../src/retouch/face/landmarks.js";
import { BEAUTY_FIELDS, EYE_SHADOW_COLORS, NEUTRAL_BEAUTY, NEUTRAL_PARAMS, ONE_TAP_BEAUTY, eyeShadowRgb, isNeutralParams, normalizeBeauty, normalizeParams } from "../src/retouch/engine/params.js";

// A made-up face: an ellipse outline centred at (0.5, 0.4) of the photo.
function fakeLandmarks(cx = 0.5, cy = 0.4, rx = 0.15, ry = 0.2) {
  const points = Array.from({ length: LANDMARK_COUNT }, () => ({ x: cx, y: cy }));
  FACE_OVAL.forEach((index, i) => {
    const angle = (i / FACE_OVAL.length) * Math.PI * 2 - Math.PI / 2;
    points[index] = { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry };
  });
  points[CHEEK_A] = { x: cx - rx, y: cy };
  points[CHEEK_B] = { x: cx + rx, y: cy };
  points[FOREHEAD] = { x: cx, y: cy - ry };
  points[CHIN] = { x: cx, y: cy + ry };
  points[NOSE_TIP] = { x: cx, y: cy + ry * 0.2 };
  JAW_A.forEach((index, i) => { points[index] = { x: cx - rx * (0.95 - i * 0.12), y: cy + ry * (0.3 + i * 0.14) }; });
  JAW_B.forEach((index, i) => { points[index] = { x: cx + rx * (0.95 - i * 0.12), y: cy + ry * (0.3 + i * 0.14) }; });
  EYE_A.forEach((index, i) => { points[index] = { x: cx - rx * 0.45 + Math.cos(i) * rx * 0.18, y: cy - ry * 0.2 + Math.sin(i) * ry * 0.04 }; });
  EYE_B.forEach((index, i) => { points[index] = { x: cx + rx * 0.45 + Math.cos(i) * rx * 0.18, y: cy - ry * 0.2 + Math.sin(i) * ry * 0.04 }; });
  return points;
}

const ASPECT = 0.75;
const face = measureFace(fakeLandmarks(), ASPECT);

test("a face is measured in photo units", () => {
  assert.ok(Math.abs(face.width - 0.3 * ASPECT) < 1e-9);
  assert.ok(Math.abs(face.height - 0.4) < 1e-9);
  assert.ok(Math.abs(face.centre.x - 0.5 * ASPECT) < 1e-3);
  assert.equal(face.jaw.length, 2);
  assert.equal(face.eyes.length, 2);
  assert.ok(face.eyes[0].centre.x < face.centre.x && face.eyes[1].centre.x > face.centre.x);
});

test("sliders at zero, or no face, give no warp at all", () => {
  assert.deepEqual(buildWarpOps([face], { slim: 0, smallFace: 0, bigEye: 0 }), []);
  assert.deepEqual(buildWarpOps([face], null), []);
  assert.deepEqual(buildWarpOps([], { slim: 100 }), []);
  assert.deepEqual(buildWarpOps(null, { slim: 100 }), []);
  assert.deepEqual(warpPoint({ x: 0.3, y: 0.4 }, []), { x: 0.3, y: 0.4 });
  assert.equal(packWarpOps([]).count, 0);
});

test("slimming moves the jaw inwards, by no more than its limit", () => {
  const ops = buildWarpOps([face], { slim: 100 });
  assert.equal(ops.length, 10);
  for (const op of ops) {
    assert.equal(op.type, OP_PUSH);
    assert.ok(Math.hypot(op.dx, op.dy) <= SLIM_MAX * face.width + 1e-12);
    // Towards the middle of the face: left side pushes right, right side left.
    assert.ok(Math.sign(op.dx) === Math.sign(face.jawTarget.x - op.x));
  }
  // The output pixel on the left jaw reads from further out: the jaw moved in.
  const jaw = face.jaw[0][1];
  assert.ok(warpPoint(jaw, ops).x < jaw.x);
  // Half the slider, half the push.
  const half = buildWarpOps([face], { slim: 50 });
  assert.ok(Math.abs(half[1].dx * 2 - ops[1].dx) < 1e-12);
});

test("no pixel anywhere moves further than a small fraction of the face", () => {
  const ops = buildWarpOps([face], { slim: 100, smallFace: 100, bigEye: 100 });
  let worst = 0;
  for (let y = 0; y <= 1; y += 0.01) {
    for (let x = 0; x <= ASPECT; x += 0.01) {
      const q = warpPoint({ x, y }, ops);
      worst = Math.max(worst, Math.hypot(q.x - x, q.y - y));
    }
  }
  assert.ok(worst > 0);
  assert.ok(worst < face.width * 0.2, `largest move was ${(worst / face.width).toFixed(3)} of the face width`);
});

test("pixels far from the face are left exactly where they were", () => {
  const ops = buildWarpOps([face], { slim: 100, smallFace: 100, bigEye: 100 });
  for (const p of [{ x: 0.01, y: 0.99 }, { x: ASPECT - 0.01, y: 0.98 }, { x: 0.02, y: 0.95 }]) {
    assert.deepEqual(warpPoint(p, ops), p);
  }
});

test("small face shrinks towards the centre and big eyes enlarge", () => {
  const small = buildWarpOps([face], { smallFace: 100 });
  assert.equal(small.length, 1);
  assert.equal(small[0].type, OP_SCALE);
  assert.ok(small[0].k > 0 && small[0].k <= SMALL_FACE_MAX * 2);
  const edge = { x: face.centre.x + face.width * 0.4, y: face.centre.y };
  // Reads from further out, so the face on screen is smaller.
  assert.ok(warpPoint(edge, small).x > edge.x);

  const eyes = buildWarpOps([face], { bigEye: 100 });
  assert.equal(eyes.length, 2);
  assert.ok(eyes.every((op) => op.k < 0 && -op.k <= BIG_EYE_MAX * 2));
  const beside = { x: face.eyes[1].centre.x + face.eyes[1].width * 0.4, y: face.eyes[1].centre.y };
  assert.ok(warpPoint(beside, eyes).x < beside.x);
});

test("many faces never overflow the shader's arrays", () => {
  const crowd = Array.from({ length: 8 }, () => face);
  const ops = buildWarpOps(crowd, { slim: 100, smallFace: 100, bigEye: 100 });
  assert.equal(ops.length, MAX_WARP_OPS);
  const packed = packWarpOps(ops);
  assert.equal(packed.a.length, MAX_WARP_OPS * 4);
  assert.equal(packed.count, MAX_WARP_OPS);
  assert.equal(packed.a[3], OP_PUSH);
});

test("beauty params default to zero, clamp to 0..100 and count as an edit", () => {
  assert.ok(isNeutralParams(NEUTRAL_PARAMS));
  const clean = normalizeParams({ beauty: { smooth: 250, slim: -5, whiten: "40" } });
  assert.equal(clean.beauty.smooth, 100);
  assert.equal(clean.beauty.slim, 0);
  assert.equal(clean.beauty.whiten, 40);
  assert.deepEqual(Object.keys(clean.beauty), [...BEAUTY_FIELDS.map((field) => field.id), "lipColor", "toneColor", "eyeShadowColor", "bgMode", "bgColor"]);
  // Two-way sliders keep their sign; an unknown lipstick shade falls back.
  assert.equal(normalizeParams({ beauty: { chin: -250 } }).beauty.chin, -100);
  assert.equal(normalizeParams({ beauty: { lipColor: "nope" } }).beauty.lipColor, clean.beauty.lipColor);
  // A shade with no lipstick applied is not an edit.
  assert.ok(isNeutralParams({ beauty: { lipColor: "red" } }));
  assert.ok(!isNeutralParams({ beauty: { smooth: 1 } }));
  assert.ok(isNeutralParams({ beauty: {} }));
});

test("with a person mask, the background is not moved and the person is", async () => {
  const { warpPointKeepingBackground, personWeight } = await import("../src/retouch/face/geometry.js");
  const ops = buildWarpOps([face], { slim: 100, smallFace: 100 });
  // The person is a disc around the face; everything else is background.
  const reach = face.width * 0.62;
  const personAt = (p) => (Math.hypot(p.x - face.centre.x, p.y - face.centre.y) < reach ? 1 : 0);
  const jaw = face.jaw[0][1];
  assert.deepEqual(warpPointKeepingBackground(jaw, ops, personAt), warpPoint(jaw, ops));
  // Just outside the person: the plain warp moves it, the masked one must not.
  const beside = { x: face.centre.x - reach - 0.02, y: face.centre.y + 0.02 };
  const plain = warpPoint(beside, ops);
  assert.ok(Math.hypot(plain.x - beside.x, plain.y - beside.y) > 1e-4);
  assert.deepEqual(warpPointKeepingBackground(beside, ops, personAt), beside);
  // The soft edge runs from "not a person" to "person" without a jump.
  assert.equal(personWeight(0), 0);
  assert.equal(personWeight(1), 1);
  assert.ok(personWeight(0.3) > 0 && personWeight(0.3) < 1);
});

test("nose, chin, forehead and mouth move the right way and stay small", async () => {
  const { NOSE_MAX, CHIN_MAX, FOREHEAD_MAX, MOUTH_MAX } = await import("../src/retouch/face/geometry.js");
  const { NOSE_WING_A, NOSE_WING_B, LIPS } = await import("../src/retouch/face/landmarks.js");
  const points = fakeLandmarks();
  points[NOSE_WING_A] = { x: 0.47, y: 0.44 };
  points[NOSE_WING_B] = { x: 0.53, y: 0.44 };
  LIPS.forEach((index, i) => { points[index] = { x: 0.5 + Math.cos(i) * 0.04, y: 0.5 + Math.sin(i) * 0.01 }; });
  const f = measureFace(points, ASPECT);
  assert.ok(Math.abs(f.down.x) < 1e-9 && Math.abs(f.down.y - 1) < 1e-9);

  const nose = buildWarpOps([f], { nose: 100 });
  assert.equal(nose.length, 2);
  assert.ok(nose[0].dx > 0 && nose[1].dx < 0);
  assert.ok(nose.every((op) => Math.hypot(op.dx, op.dy) <= NOSE_MAX * f.width + 1e-12));

  const longer = buildWarpOps([f], { chin: 100 });
  const shorter = buildWarpOps([f], { chin: -100 });
  assert.ok(longer[0].dy > 0 && shorter[0].dy < 0);
  assert.ok(Math.abs(longer[0].dy) <= CHIN_MAX * f.height + 1e-12);

  const tall = buildWarpOps([f], { forehead: 100 });
  assert.ok(tall[0].dy < 0 && Math.abs(tall[0].dy) <= FOREHEAD_MAX * f.height + 1e-12);

  const bigMouth = buildWarpOps([f], { mouth: 100 });
  const smallMouth = buildWarpOps([f], { mouth: -100 });
  assert.ok(bigMouth[0].k < 0 && smallMouth[0].k > 0);
  assert.ok(Math.abs(bigMouth[0].k) <= MOUTH_MAX * 2 + 1e-12);
});

test("repair spots: brush size, clean-up, tap position and packing", async () => {
  const { HEAL_RADIUS_MAX, HEAL_RADIUS_MIN, MAX_HEAL_SPOTS, brushRadius, normalizeHeal, packHealSpots, tapToPhoto } = await import("../src/retouch/heal.js");
  assert.ok(brushRadius(1) > HEAL_RADIUS_MIN && brushRadius(1) < brushRadius(50) && brushRadius(50) < brushRadius(100));
  assert.ok(Math.abs(brushRadius(100) - HEAL_RADIUS_MAX) < 1e-12);
  assert.deepEqual(normalizeHeal("no"), []);
  assert.deepEqual(normalizeHeal([{ x: 0.2, y: 0.3, r: 9 }, { x: "bad", y: 1, r: 1 }, null]), [{ x: 0.2, y: 0.3, r: HEAL_RADIUS_MAX }]);
  const many = Array.from({ length: MAX_HEAL_SPOTS + 5 }, (_, i) => ({ x: i, y: 0.5, r: 0.01 }));
  const kept = normalizeHeal(many);
  assert.equal(kept.length, MAX_HEAL_SPOTS);
  assert.equal(kept[0].x, 5);
  // The picture is drawn at 100,50 and is 300x400 on screen; the photo is 3:4.
  const rect = { left: 100, top: 50, width: 300, height: 400 };
  assert.deepEqual(tapToPhoto(250, 250, rect, 0.75), { x: 0.375, y: 0.5 });
  assert.equal(tapToPhoto(90, 250, rect, 0.75), null);
  assert.equal(tapToPhoto(250, 460, rect, 0.75), null);
  const packed = packHealSpots([{ x: 0.1, y: 0.2, r: 0.01 }]);
  assert.equal(packed.count, 1);
  assert.equal(packed.data.length, MAX_HEAL_SPOTS * 4);
  assert.ok(Math.abs(packed.data[2] - 0.01) < 1e-6);
  // Repairs are an edit, and are kept by normalizeParams.
  assert.ok(!isNeutralParams({ heal: [{ x: 0.1, y: 0.2, r: 0.01 }] }));
  assert.deepEqual(normalizeParams({}).heal, []);
});

test("a tap on a cropped or turned picture lands on the right part of the photo", async () => {
  const { tapToPhoto } = await import("../src/retouch/heal.js");
  const { cropView } = await import("../src/retouch/cropMath.js");
  const photo = { width: 300, height: 400 };
  const rect = { left: 0, top: 0, width: 150, height: 200 };
  const near = (a, b) => assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6, JSON.stringify([a, b]));
  // The right-hand, lower quarter of the photo is all that is shown.
  const quarter = cropView({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, photo);
  near(tapToPhoto(75, 100, rect, 0.75, quarter.uvMatrix), { x: 0.75 * 0.75, y: 0.75 });
  // Mirrored: a tap on the left quarter of the screen is the photo's right.
  const mirrored = cropView({ flipX: true }, photo);
  near(tapToPhoto(37.5, 100, rect, 0.75, mirrored.uvMatrix), { x: 0.75 * 0.75, y: 0.5 });
  // No crop: the identity.
  near(tapToPhoto(75, 100, rect, 0.75, cropView({}, photo).uvMatrix), { x: 0.375, y: 0.5 });
});

test("small head shrinks the whole head evenly, from the crown to the chin", async () => {
  const { OP_HEAD, SMALL_HEAD_MAX, HEAD_CROWN } = await import("../src/retouch/face/geometry.js");
  const ops = buildWarpOps([face], { smallHead: 100 });
  assert.equal(ops.length, 1);
  const [head] = ops;
  assert.equal(head.type, OP_HEAD);
  // At 100 the head is SMALL_HEAD_MAX smaller: the inverse map reads 1 / (1 - max) as far out.
  assert.ok(Math.abs((1 + head.k) * (1 - SMALL_HEAD_MAX) - 1) < 1e-12);
  // The ellipse runs from the chin to a guessed crown above the forehead.
  assert.ok(Math.abs(head.b * 2 - face.height * (1 + HEAD_CROWN)) < 1e-12);
  assert.ok(Math.abs(head.y + head.b - face.chin.y) < 1e-12);
  // Evenly: the eyes and the chin are read from the same scale, so the face keeps its shape.
  for (const p of [face.eyes[0].centre, face.chin, face.forehead]) {
    const q = warpPoint(p, [head]);
    assert.ok(Math.abs(q.x - (head.x + (p.x - head.x) * (1 + head.k))) < 1e-12);
    assert.ok(Math.abs(q.y - (head.y + (p.y - head.y) * (1 + head.k))) < 1e-12);
  }
  // Half the slider, about half the shrink.
  const [half] = buildWarpOps([face], { smallHead: 50 });
  assert.ok(Math.abs(half.k * 2 - head.k) < head.k * 0.05);
});

test("small head: the background closes in over a narrow ring and is left alone beyond it, without a fold", async () => {
  const { HEAD_RING } = await import("../src/retouch/face/geometry.js");
  const [head] = buildWarpOps([face], { smallHead: 100 });
  // Along every direction out of the head, positions are read further out
  // the further out they are (no fold), and from the ring on, unmoved.
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2;
    const dir = { x: Math.cos(angle), y: Math.sin(angle) };
    // The distance to the ellipse's edge along this direction.
    const edge = 1 / Math.hypot(dir.x / head.a, dir.y / head.b);
    let last = -1;
    for (let t = 0; t <= edge * (1 + HEAD_RING) * 1.2; t += edge / 200) {
      const p = { x: head.x + dir.x * t, y: head.y + dir.y * t };
      const q = warpPoint(p, [head]);
      const out = Math.hypot(q.x - head.x, q.y - head.y);
      assert.ok(out > last, `fold at angle ${i}`);
      last = out;
      if (t >= edge * (1 + HEAD_RING)) assert.deepEqual(q, p);
    }
  }
  // The mask does not hold it back: background just outside the head moves too.
  const { warpPointKeepingBackground } = await import("../src/retouch/face/geometry.js");
  const beside = { x: head.x + head.a * 1.1, y: head.y };
  assert.deepEqual(warpPointKeepingBackground(beside, [head], () => 0), warpPoint(beside, [head]));
  assert.notDeepEqual(warpPoint(beside, [head]), beside);
});

test("the head's crown and sides are read off the person mask, within limits", async () => {
  const { headShape, HEAD_CROWN, HEAD_HALF } = await import("../src/retouch/face/geometry.js");
  // Without a mask: the guess.
  const guess = headShape(face);
  assert.ok(Math.abs(guess.a - face.width * HEAD_HALF) < 1e-12);
  assert.ok(Math.abs(guess.b * 2 - face.height * (1 + HEAD_CROWN)) < 1e-12);
  assert.equal(guess.angle, 0);
  // A head (with hair) that ends 0.1 above the forehead and is 0.17 wide each side of the face's middle
  // (within the 0.5..0.85 face widths the reading is held to).
  const crownY = face.forehead.y - 0.1;
  const mask = (p) => (p.y >= crownY && Math.abs(p.x - face.centre.x) <= 0.17 ? 1 : 0);
  const read = headShape(face, mask);
  assert.ok(Math.abs(read.centre.y - read.b - crownY) <= face.height / 48 + 1e-9);
  assert.ok(Math.abs(read.a - 0.17) <= face.width / 48 + 1e-9);
  // A mask that runs on and on is held to the limits.
  const everywhere = headShape(face, () => 1);
  assert.ok(Math.abs(everywhere.a - face.width * 0.85) < 1e-12);
  assert.ok(Math.abs(everywhere.b * 2 - face.height * 1.8) < 1e-12);
  // A tilted face: the ellipse follows it.
  const tilted = measureFace(fakeLandmarks().map((p) => ({ x: 0.5 + (p.x - 0.5) * Math.cos(0.3) - (p.y - 0.4) * Math.sin(0.3), y: 0.4 + (p.x - 0.5) * Math.sin(0.3) + (p.y - 0.4) * Math.cos(0.3) })), 1);
  assert.ok(Math.abs(headShape(tilted).angle + 0.3) < 1e-9);
});

const NEW_SLIDERS = ["wrinkle", "eyeBag", "doubleChin", "brow", "eyeliner", "eyeShadow", "lash", "contour"];

test("the newer beauty sliders start at zero, only go up, and stay out of one-tap", () => {
  for (const id of NEW_SLIDERS) {
    const field = BEAUTY_FIELDS.find((entry) => entry.id === id);
    assert.ok(field, id);
    assert.equal(field.min, 0);
    assert.equal(field.max, 100);
    assert.equal(NEUTRAL_BEAUTY[id], 0);
    assert.equal(normalizeBeauty({ [id]: 250 })[id], 100);
    assert.equal(normalizeBeauty({ [id]: -40 })[id], 0);
    assert.ok(!isNeutralParams({ beauty: { [id]: 1 } }));
    assert.ok(!(id in ONE_TAP_BEAUTY));
  }
  assert.equal(new Set(BEAUTY_FIELDS.map((field) => field.id)).size, BEAUTY_FIELDS.length);
});

test("eye shadow: a shade that alone changes nothing, and an unknown one falls back", () => {
  assert.ok(EYE_SHADOW_COLORS.length >= 3 && EYE_SHADOW_COLORS.length <= 4);
  assert.equal(normalizeBeauty({ eyeShadowColor: "nope" }).eyeShadowColor, EYE_SHADOW_COLORS[0].id);
  assert.equal(normalizeBeauty({ eyeShadowColor: "smoke" }).eyeShadowColor, "smoke");
  assert.ok(isNeutralParams({ beauty: { eyeShadowColor: "smoke" } }));
  assert.deepEqual(eyeShadowRgb("nope"), EYE_SHADOW_COLORS[0].rgb);
  for (const entry of EYE_SHADOW_COLORS) assert.ok(entry.rgb.length === 3 && entry.rgb.every((v) => v >= 0 && v <= 255));
});

test("double chin lifts what is under the chin, upwards, by a capped amount", () => {
  assert.deepEqual(buildWarpOps([face], { doubleChin: 0 }), []);
  assert.deepEqual(buildWarpOps([face], { doubleChin: -50 }), []);
  const ops = buildWarpOps([face], { doubleChin: 100 });
  assert.equal(ops.length, 3);
  const cap = DOUBLE_CHIN_MAX * face.height;
  for (const op of ops) {
    assert.equal(op.type, OP_PUSH);
    // Centred below the jaw, pushing against the face's "down".
    assert.ok(op.y > face.chin.y - 0.1 * face.height);
    assert.ok(op.dx * face.down.x + op.dy * face.down.y < 0);
    assert.ok(Math.hypot(op.dx, op.dy) <= cap + 1e-12);
  }
  // The middle one sits straight under the chin and moves the full amount.
  const under = { x: face.chin.x + face.down.x * face.width * DOUBLE_CHIN_DROP, y: face.chin.y + face.down.y * face.width * DOUBLE_CHIN_DROP };
  assert.ok(Math.abs(ops[0].x - under.x) < 1e-12 && Math.abs(ops[0].y - under.y) < 1e-12);
  assert.ok(Math.abs(Math.hypot(ops[0].dx, ops[0].dy) - cap) < 1e-12);
  // Content moves up: the output under the chin shows what was lower down.
  const from = warpPoint(under, ops);
  assert.ok(from.y > under.y);
  // No point is read from further away than the three pushes together allow.
  assert.ok(from.y - under.y <= cap * 2.2 + 1e-12);
  // The chin itself moves much less than what is under it, the mouth not at all.
  const chinFrom = warpPoint(face.chin, ops);
  assert.ok(Math.hypot(chinFrom.x - face.chin.x, chinFrom.y - face.chin.y) < 0.4 * (from.y - under.y));
  const mouth = { x: face.chin.x - face.down.x * face.width * (DOUBLE_CHIN_REACH - DOUBLE_CHIN_DROP + 0.02), y: face.chin.y - face.down.y * face.width * (DOUBLE_CHIN_REACH - DOUBLE_CHIN_DROP + 0.02) };
  const mouthFrom = warpPoint(mouth, [ops[0]]);
  assert.deepEqual(mouthFrom, mouth);
  // Half the slider, half the move.
  const half = buildWarpOps([face], { doubleChin: 50 });
  assert.ok(Math.abs(half[0].dy * 2 - ops[0].dy) < 1e-12);
  // Unlike small head, it leaves the background where it is.
  assert.ok(ops.every((op) => op.type === OP_PUSH));
});

test("the faces' part of the photo: every landmark inside, with a margin, never outside the photo", () => {
  const a = fakeLandmarks(0.5, 0.4, 0.15, 0.2);
  const region = faceRegion([a], 0.2);
  assert.ok(Math.abs(region.x - (0.35 - 0.06)) < 1e-9);
  assert.ok(Math.abs(region.y - (0.2 - 0.08)) < 1e-9);
  assert.ok(Math.abs(region.width - 0.42) < 1e-9);
  assert.ok(Math.abs(region.height - 0.56) < 1e-9);
  const edge = faceRegion([fakeLandmarks(0.1, 0.9, 0.15, 0.2)], 0.2);
  assert.ok(edge.x === 0 && edge.y >= 0 && edge.x + edge.width <= 1 && edge.y + edge.height <= 1 + 1e-12);
  const two = faceRegion([a, fakeLandmarks(0.8, 0.6, 0.1, 0.12)], 0);
  assert.ok(Math.abs(two.x - 0.35) < 1e-9 && Math.abs(two.x + two.width - 0.9) < 1e-9);
  assert.ok(Math.abs(two.y - 0.2) < 1e-9 && Math.abs(two.y + two.height - 0.72) < 1e-9);
  assert.deepEqual(faceRegion([]), { x: 0, y: 0, width: 1, height: 1 });
});
