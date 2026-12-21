// From face landmarks to the numbers the beauty stage needs. Pure maths: the
// shader in engine/shaders.js runs warpPoint's formula, tests run this file.
//
// Positions are in "photo units": y runs 0..1 down the photo and x runs
// 0..aspect across it, so a distance means the same in both directions and
// the same on the small preview as on the full-size export.
import { CHEEK_A, CHEEK_B, CHIN, EYE_A, EYE_B, FACE_OVAL, FOREHEAD, JAW_A, JAW_B, JAW_WEIGHTS, LIPS, NOSE_TIP, NOSE_WING_A, NOSE_WING_B } from "./landmarks.js";

export const MAX_WARP_OPS = 72;
export const OP_PUSH = 0;
export const OP_SCALE = 1;
// Body shaping (body/geometry.js) adds two more kinds of operation.
export const OP_SQUEEZE = 2;
export const OP_STRETCH = 3;
// Small head: the whole head shrinks evenly inside an ellipse fitted to it,
// and the background around it follows over a narrow ring (HEAD_RING).
export const OP_HEAD = 4;
// A squeeze narrows what lies within `radius` of its line evenly. Out to
// SQUEEZE_FLAT radii everything simply moves along with the limb's edge, so a
// neighbouring arm or leg is shifted, not stretched; from there the move
// fades away, and is gone SQUEEZE_REACH radii out.
export const SQUEEZE_FLAT = 4;
export const SQUEEZE_REACH = 6;

// How far each slider goes at 100. Deliberately small: at full strength the
// face must still be recognisably the same person.
export const SLIM_MAX = 0.04; // each jaw point moves at most 4% of the face's width
export const SMALL_FACE_MAX = 0.05; // the face shrinks at most 5%
export const SMALL_HEAD_MAX = 0.07; // the whole head, hair included, shrinks at most 7%
export const BIG_EYE_MAX = 0.1; // eyes grow at most 10%
export const NOSE_MAX = 0.03; // each side of the nose moves in at most 3% of the face's width
export const CHIN_MAX = 0.05; // the chin moves at most 5% of the face's height, either way
export const FOREHEAD_MAX = 0.04; // the top of the forehead, likewise
export const MOUTH_MAX = 0.1; // the mouth shrinks or grows at most 10%
export const DOUBLE_CHIN_MAX = 0.035; // what is under the chin moves up at most 3.5% of the face's height
// How far from the face a change reaches. Kept tight: whatever is beside the
// face (a wall, a railing) bends with it, and a bent straight line gives the
// edit away.
const PUSH_REACH = 0.24; // of the face's width, around each jaw point
// The head is fitted with an ellipse. Without a person mask to measure it
// on, the crown is guessed HEAD_CROWN face heights above the top of the
// forehead and the head HEAD_HALF face widths to either side of its middle.
export const HEAD_CROWN = 0.4;
export const HEAD_HALF = 0.62;
// Outside the ellipse the move fades out over this much of the head's own
// size. Inside the ring the background is drawn a little larger to fill in
// for the smaller head; beyond it nothing moves. Narrower bends straight
// lines more sharply: at 0.55 stair edges beside a selfie's head visibly
// waved at full strength, at 0.7 they only curve gently. Nothing folds.
export const HEAD_RING = 0.7;
const SCALE_REACH = 0.72; // of the face's longer side, around its centre
export const DOUBLE_CHIN_DROP = 0.17; // of the face's width: how far under the chin the lift is centred
export const DOUBLE_CHIN_REACH = 0.22; // of the face's width, around each lift

const point = (landmarks, index, aspect) => ({ x: landmarks[index].x * aspect, y: landmarks[index].y });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const centroid = (landmarks, indices, aspect) => {
  let x = 0;
  let y = 0;
  for (const index of indices) {
    x += landmarks[index].x * aspect;
    y += landmarks[index].y;
  }
  return { x: x / indices.length, y: y / indices.length };
};

/** The measurements of one face, in photo units. */
export function measureFace(landmarks, aspect) {
  const cheekA = point(landmarks, CHEEK_A, aspect);
  const cheekB = point(landmarks, CHEEK_B, aspect);
  const forehead = point(landmarks, FOREHEAD, aspect);
  const chin = point(landmarks, CHIN, aspect);
  const nose = point(landmarks, NOSE_TIP, aspect);
  const eyeSize = (indices) => {
    let min = Infinity;
    let max = -Infinity;
    for (const index of indices) {
      const x = landmarks[index].x * aspect;
      min = Math.min(min, x);
      max = Math.max(max, x);
    }
    return max - min;
  };
  return {
    width: distance(cheekA, cheekB),
    height: distance(forehead, chin),
    centre: centroid(landmarks, FACE_OVAL, aspect),
    // The jaw is pushed towards a point between the nose and the chin.
    jawTarget: { x: (nose.x + chin.x) / 2, y: (nose.y + chin.y) / 2 },
    jaw: [JAW_A, JAW_B].map((side) => side.map((index) => point(landmarks, index, aspect))),
    eyes: [EYE_A, EYE_B].map((indices) => ({ centre: centroid(landmarks, indices, aspect), width: eyeSize(indices) })),
    // Unit vector pointing down the face, so a tilted head is shaped along its own axis.
    down: { x: (chin.x - forehead.x) / (distance(forehead, chin) || 1), y: (chin.y - forehead.y) / (distance(forehead, chin) || 1) },
    forehead,
    chin,
    nose: { centre: nose, wings: [point(landmarks, NOSE_WING_A, aspect), point(landmarks, NOSE_WING_B, aspect)] },
    mouth: { centre: centroid(landmarks, LIPS, aspect), width: eyeSize(LIPS) },
  };
}

/**
 * The warp for these faces and slider values, as a list of operations:
 *   push   { type: OP_PUSH,  x, y, radius, dx, dy }  content near (x, y) moves by (dx, dy)
 *   scale  { type: OP_SCALE, x, y, radius, k }       k > 0 shrinks, k < 0 enlarges, around (x, y)
 * Every operation fades to nothing at its radius.
 */
export function buildWarpOps(faces, beauty) {
  const ops = [];
  const slim = (beauty?.slim || 0) / 100;
  const small = (beauty?.smallFace || 0) / 100;
  const bigEye = (beauty?.bigEye || 0) / 100;
  const head = (beauty?.smallHead || 0) / 100;
  const nose = (beauty?.nose || 0) / 100;
  const chin = (beauty?.chin || 0) / 100;
  const forehead = (beauty?.forehead || 0) / 100;
  const mouth = (beauty?.mouth || 0) / 100;
  const doubleChin = Math.max(0, beauty?.doubleChin || 0) / 100;
  if (!faces?.length || [slim, small, head, bigEye, nose, chin, forehead, mouth, doubleChin].every((value) => value === 0)) return ops;

  for (const face of faces) {
    if (slim > 0) {
      for (const side of face.jaw) {
        side.forEach((p, i) => {
          const dx = face.jawTarget.x - p.x;
          const dy = face.jawTarget.y - p.y;
          const length = Math.hypot(dx, dy) || 1;
          const amount = slim * SLIM_MAX * face.width * JAW_WEIGHTS[i];
          ops.push({ type: OP_PUSH, x: p.x, y: p.y, radius: face.width * PUSH_REACH, dx: (dx / length) * amount, dy: (dy / length) * amount });
        });
      }
    }
    if (small > 0) {
      ops.push({ type: OP_SCALE, x: face.centre.x, y: face.centre.y, radius: Math.max(face.width, face.height) * SCALE_REACH, k: small * SMALL_FACE_MAX * 2 });
    }
    // The head is more than the face: hair above, ears at the sides. It
    // shrinks evenly, so it keeps its shape, and the background around it
    // closes in over a narrow ring: one smooth picture, nothing torn.
    if (head > 0) {
      const shape = face.head || headShape(face);
      ops.push({ type: OP_HEAD, x: shape.centre.x, y: shape.centre.y, a: shape.a, b: shape.b, angle: shape.angle, k: 1 / (1 - head * SMALL_HEAD_MAX) - 1 });
    }
    if (bigEye > 0) {
      for (const eye of face.eyes) {
        ops.push({ type: OP_SCALE, x: eye.centre.x, y: eye.centre.y, radius: eye.width * 1.15, k: -bigEye * BIG_EYE_MAX * 2 });
      }
    }
    if (nose > 0 && face.nose) {
      for (const wing of face.nose.wings) {
        const dx = face.nose.centre.x - wing.x;
        const dy = face.nose.centre.y - wing.y;
        const length = Math.hypot(dx, dy) || 1;
        const amount = nose * NOSE_MAX * face.width;
        ops.push({ type: OP_PUSH, x: wing.x, y: wing.y, radius: face.width * 0.13, dx: (dx / length) * amount, dy: (dy / length) * amount });
      }
    }
    // Positive makes the chin or forehead longer, negative shorter.
    if (chin !== 0 && face.down) {
      const amount = chin * CHIN_MAX * face.height;
      ops.push({ type: OP_PUSH, x: face.chin.x, y: face.chin.y, radius: face.width * 0.34, dx: face.down.x * amount, dy: face.down.y * amount });
    }
    if (forehead !== 0 && face.down) {
      const amount = forehead * FOREHEAD_MAX * face.height;
      ops.push({ type: OP_PUSH, x: face.forehead.x, y: face.forehead.y, radius: face.width * 0.36, dx: -face.down.x * amount, dy: -face.down.y * amount });
    }
    // Double chin: what hangs under the chin and jaw is lifted towards them.
    // The pushes sit below the jawline, so the chin itself hardly moves.
    if (doubleChin > 0 && face.down) {
      const amount = doubleChin * DOUBLE_CHIN_MAX * face.height;
      const lift = (p, drop, weight) => {
        ops.push({
          type: OP_PUSH,
          x: p.x + face.down.x * face.width * drop,
          y: p.y + face.down.y * face.width * drop,
          radius: face.width * DOUBLE_CHIN_REACH,
          dx: -face.down.x * amount * weight,
          dy: -face.down.y * amount * weight,
        });
      };
      lift(face.chin, DOUBLE_CHIN_DROP, 1);
      for (const side of face.jaw) lift(side[side.length - 1], DOUBLE_CHIN_DROP * 0.8, 0.6);
    }
    // Positive makes the mouth bigger.
    if (mouth !== 0 && face.mouth) {
      ops.push({ type: OP_SCALE, x: face.mouth.centre.x, y: face.mouth.centre.y, radius: face.mouth.width * 0.95, k: -mouth * MOUTH_MAX * 2 });
    }
  }
  return ops.slice(0, MAX_WARP_OPS);
}

/**
 * The head as an ellipse along the face's own axis, in photo units:
 * { centre, a (half its width), b (half its height), angle (of the face's
 * downward axis from straight down, as Math.atan2(down.x, down.y)) }.
 * It runs from the crown to the chin. With `personAt(point)`, the person mask
 * (0..1), the crown and the sides are read off the mask, within limits;
 * without it they are guessed from the face.
 */
export function headShape(face, personAt = null) {
  const { down, width, height, forehead, chin } = face;
  const up = { x: -down.x, y: -down.y };
  const across = { x: -down.y, y: down.x };
  const at = (from, dir, t) => ({ x: from.x + dir.x * t, y: from.y + dir.y * t });
  // How far the person reaches from `from` towards `dir`, at most `limit`.
  // Past the photo's edge the mask reads 0, so the edge ends the walk too.
  const reach = (from, dir, limit) => {
    const step = limit / 48;
    for (let t = step; t <= limit; t += step) if (personAt(at(from, dir, t)) < 0.5) return t - step;
    return limit;
  };
  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const crown = personAt ? clamp(reach(forehead, up, height), 0.15 * height, 0.8 * height) : HEAD_CROWN * height;
  const b = (crown + height) / 2;
  const centre = at(chin, up, b);
  let half = HEAD_HALF * width;
  if (personAt) {
    // As wide as the head is at its middle or at the face's, whichever is wider.
    half = 0;
    for (const level of [centre, face.centre]) half = Math.max(half, reach(level, across, width), reach(level, { x: -across.x, y: -across.y }, width));
    half = clamp(half, 0.5 * width, 0.85 * width);
  }
  return { centre, a: half, b, angle: Math.atan2(down.x, down.y) };
}

const smoothstep = (edge0, edge1, value) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * One stretch operation at the output height `y` (0..1 down the photo): the
 * height it is read from. Whole rows move, so straight lines stay straight.
 *   stretch { type: OP_STRETCH, top, from, to, up, down }
 * The rows from..to (hips to feet) are drawn longer by up + down. Everything
 * between top (above the head) and from moves up by `up`, the feet move down
 * by `down`, and the room above `top` and below `to` is squeezed to pay for
 * it. The photo's top and bottom edges stay where they are.
 */
export function stretchRow(y, op) {
  const top = op.top - op.up;
  const from = op.from - op.up;
  const to = op.to + op.down;
  // Outside the photo nothing is stretched.
  if (y <= 0 || y >= 1) return y;
  if (y < top) return (y * op.top) / top;
  if (y < from) return y + op.up;
  if (y < to) return op.from + ((y - from) * (op.to - op.from)) / (to - from);
  return op.to + ((y - to) * (1 - op.to)) / Math.max(1 - to, 1e-6);
}

/** `p` after the stretch operations alone. They are applied before the rest. */
export function stretchPoint(p, ops) {
  let y = p.y;
  for (const op of ops) if (op.type === OP_STRETCH) y = stretchRow(y, op);
  return { x: p.x, y };
}

/**
 * Where the output pixel at `p` is read from. This is the inverse map a
 * shader needs. Stretches come first and move `p` itself; every other
 * operation is then evaluated at that position and the offsets are added up.
 *   squeeze { type: OP_SQUEEZE, x, y, bx, by, radius, k, fade }
 * A squeeze makes the limb along the line (x, y)→(bx, by), `radius` to either
 * side of it, narrower by the fraction k (see SQUEEZE_FLAT for what happens
 * beside the limb). It fades out around the line's two ends: half strength
 * at an end, none `fade` of the line's length beyond it.
 *   head    { type: OP_HEAD, x, y, a, b, angle, k }
 * Everything inside the ellipse (see headShape) shrinks by k around its
 * middle, as a scale does; outside it the move fades to nothing over
 * HEAD_RING of the ellipse's size, smoothly, so no line is broken.
 */
export function warpPoint(p, ops) {
  const base = stretchPoint(p, ops);
  let x = base.x;
  let y = base.y;
  for (const op of ops) {
    if (op.type === OP_STRETCH) continue;
    const dx = base.x - op.x;
    const dy = base.y - op.y;
    if (op.type === OP_HEAD) {
      const sin = Math.sin(op.angle);
      const cos = Math.cos(op.angle);
      const rho = Math.hypot((cos * dx - sin * dy) / op.a, (sin * dx + cos * dy) / op.b);
      if (rho >= 1 + HEAD_RING) continue;
      const w = 1 - smoothstep(1, 1 + HEAD_RING, rho);
      x += dx * op.k * w;
      y += dy * op.k * w;
      continue;
    }
    const r2 = op.radius * op.radius;
    if (op.type === OP_SQUEEZE) {
      const ex = op.bx - op.x;
      const ey = op.by - op.y;
      const t = (dx * ex + dy * ey) / (ex * ex + ey * ey || 1);
      const nx = dx - ex * t;
      const ny = dy - ey * t;
      const s = Math.sqrt((nx * nx + ny * ny) / r2);
      if (s >= SQUEEZE_REACH) continue;
      const across = s <= 1 ? 1 : (1 - smoothstep(SQUEEZE_FLAT, SQUEEZE_REACH, s)) / s;
      const w = across * smoothstep(-op.fade, op.fade, t) * smoothstep(-op.fade, op.fade, 1 - t);
      x += nx * op.k * w;
      y += ny * op.k * w;
      continue;
    }
    const d2 = dx * dx + dy * dy;
    if (d2 >= r2) continue;
    const w = (1 - d2 / r2) ** 2;
    if (op.type === OP_PUSH) {
      x -= op.dx * w;
      y -= op.dy * w;
    } else {
      x += dx * op.k * w;
      y += dy * op.k * w;
    }
  }
  return { x, y };
}

/**
 * Body and face operations as the one list the shader takes. Stretches go
 * first (the shader relies on it), then the body, then the faces; if there
 * are more than the shader holds, the last faces' operations are dropped.
 */
export function combineWarpOps(bodyOps, faceOps) {
  const all = [...(bodyOps || []), ...(faceOps || [])];
  return [...all.filter((op) => op.type === OP_STRETCH), ...all.filter((op) => op.type !== OP_STRETCH)].slice(0, MAX_WARP_OPS);
}

// The person mask is soft. A pixel counts as fully "person" from PERSON_FULL
// up, which also takes in a thin rim of background around the outline, so the
// outline itself always moves with the person.
export const PERSON_NONE = 0.04;
export const PERSON_FULL = 0.4;

export function personWeight(confidence) {
  const t = Math.min(1, Math.max(0, (confidence - PERSON_NONE) / (PERSON_FULL - PERSON_NONE)));
  return t * t * (3 - 2 * t);
}

/**
 * warpPoint, with the background left where it was. `personAt(p)` is the
 * person mask (0..1) at a photo position.
 *   background before and after  → not moved: the pixel is the original one
 *   person before or after       → moved
 * Where a face has shrunk, the strip it uncovered was person before, so it is
 * filled with the background from just beside it.
 */
export function warpPointKeepingBackground(p, ops, personAt) {
  // A stretch moves whole rows, background included, so it is not held back.
  // Small head moves everything too; the rest move only the person.
  const base = stretchPoint(p, ops);
  const rest = ops.filter((op) => op.type !== OP_STRETCH);
  const q = warpPoint(base, rest.filter((op) => op.type !== OP_HEAD));
  const f = warpPoint(base, rest.filter((op) => op.type === OP_HEAD));
  const keep = Math.max(personWeight(personAt(base)), personWeight(personAt(q)));
  return { x: base.x + (q.x - base.x) * keep + (f.x - base.x), y: base.y + (q.y - base.y) * keep + (f.y - base.y) };
}

/** The operations packed for the shader's two vec4 arrays. */
export function packWarpOps(ops) {
  const a = new Float32Array(MAX_WARP_OPS * 4);
  const b = new Float32Array(MAX_WARP_OPS * 4);
  ops.forEach((op, i) => {
    if (op.type === OP_STRETCH) {
      a.set([op.top, op.from, op.to, op.type], i * 4);
      b.set([op.up, op.down, 0, 0], i * 4);
    } else if (op.type === OP_SQUEEZE) {
      a.set([op.x, op.y, op.radius, op.type], i * 4);
      b.set([op.bx, op.by, op.k, op.fade], i * 4);
    } else if (op.type === OP_HEAD) {
      a.set([op.x, op.y, op.a, op.type], i * 4);
      b.set([op.b, op.angle, op.k, 0], i * 4);
    } else {
      a.set([op.x, op.y, op.radius, op.type], i * 4);
      b.set([op.dx || 0, op.dy || 0, op.k || 0, 0], i * 4);
    }
  });
  return { a, b, count: ops.length };
}

/**
 * The part of the photo that holds the faces, with a margin, as fractions of
 * the photo ({ x, y, width, height }, top-left origin). The fine masks cover
 * only this, so they stay sharp when the face is small in the frame.
 */
export function faceRegion(faceLandmarks, margin = 0.18) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const landmarks of faceLandmarks || []) {
    for (const p of landmarks) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  if (!(x1 > x0) || !(y1 > y0)) return { x: 0, y: 0, width: 1, height: 1 };
  const mx = (x1 - x0) * margin;
  const my = (y1 - y0) * margin;
  const x = Math.max(0, x0 - mx);
  const y = Math.max(0, y0 - my);
  return { x, y, width: Math.min(1, x1 + mx) - x, height: Math.min(1, y1 + my) - y };
}
