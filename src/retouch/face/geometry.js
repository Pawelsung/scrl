// From face landmarks to the numbers the beauty stage needs. Pure maths: the
// shader in engine/shaders.js runs warpPoint's formula, tests run this file.
//
// Positions are in "photo units": y runs 0..1 down the photo and x runs
// 0..aspect across it, so a distance means the same in both directions and
// the same on the small preview as on the full-size export.
import { CHEEK_A, CHEEK_B, CHIN, EYE_A, EYE_B, FACE_OVAL, FOREHEAD, JAW_A, JAW_B, JAW_WEIGHTS, NOSE_TIP } from "./landmarks.js";

export const MAX_WARP_OPS = 48;
export const OP_PUSH = 0;
export const OP_SCALE = 1;

// How far each slider goes at 100. Deliberately small: at full strength the
// face must still be recognisably the same person.
export const SLIM_MAX = 0.04; // each jaw point moves at most 4% of the face's width
export const SMALL_FACE_MAX = 0.05; // the face shrinks at most 5%
export const BIG_EYE_MAX = 0.1; // eyes grow at most 10%
// How far from the face a change reaches. Kept tight: whatever is beside the
// face (a wall, a railing) bends with it, and a bent straight line gives the
// edit away.
const PUSH_REACH = 0.24; // of the face's width, around each jaw point
const SCALE_REACH = 0.72; // of the face's longer side, around its centre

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
  if (!faces?.length || (slim === 0 && small === 0 && bigEye === 0)) return ops;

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
    if (bigEye > 0) {
      for (const eye of face.eyes) {
        ops.push({ type: OP_SCALE, x: eye.centre.x, y: eye.centre.y, radius: eye.width * 1.15, k: -bigEye * BIG_EYE_MAX * 2 });
      }
    }
  }
  return ops.slice(0, MAX_WARP_OPS);
}

/**
 * Where the output pixel at `p` is read from. This is the inverse map a
 * shader needs: every operation is evaluated at the output position and the
 * offsets are added up.
 */
export function warpPoint(p, ops) {
  let x = p.x;
  let y = p.y;
  for (const op of ops) {
    const dx = p.x - op.x;
    const dy = p.y - op.y;
    const r2 = op.radius * op.radius;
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
  const q = warpPoint(p, ops);
  const keep = Math.max(personWeight(personAt(p)), personWeight(personAt(q)));
  return { x: p.x + (q.x - p.x) * keep, y: p.y + (q.y - p.y) * keep };
}

/** The operations packed for the shader's two vec4 arrays. */
export function packWarpOps(ops) {
  const a = new Float32Array(MAX_WARP_OPS * 4);
  const b = new Float32Array(MAX_WARP_OPS * 4);
  ops.forEach((op, i) => {
    a.set([op.x, op.y, op.radius, op.type], i * 4);
    b.set([op.dx || 0, op.dy || 0, op.k || 0, 0], i * 4);
  });
  return { a, b, count: ops.length };
}
