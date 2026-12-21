// From pose landmarks to the warp that reshapes a body. Pure maths, like
// face/geometry.js, and in the same "photo units": y runs 0..1 down the photo
// and x runs 0..aspect across it. The operations it builds are the ones
// warpPoint() there and the shader in engine/shaders.js both run.
import { OP_PUSH, OP_SQUEEZE, OP_STRETCH } from "../face/geometry.js";
import { ANKLE, ELBOW, HEEL, HIP, KNEE, NOSE, SHOULDER, TOE, WRIST } from "./landmarks.js";

// How far each slider goes at 100. Small on purpose: the person must still
// look like themselves, and nothing may fold over.
export const HEIGHT_MAX = 0.1; // the legs are drawn at most 10% longer
export const HEIGHT_ROOM = 0.5; // and use at most half the room above the head and below the feet
export const WAIST_MAX = 0.12; // the waist gets at most 12% narrower
export const ARM_MAX = 0.12; // and so does each arm
export const LEG_MAX = 0.12; // and each leg
export const SHOULDER_MAX = 0.06; // each shoulder moves at most 6% of the shoulders' width

// A point the model is unsure of, or that lies outside the photo, is not used.
export const MIN_VISIBILITY = 0.5;
const FRAME_SLACK = 0.03;
// Shortest stretch of leg, and least spare room, that 增高 can work with (of the photo's height).
const MIN_LEG_SPAN = 0.12;
const MIN_ROOM = 0.02;
// A person leaning further than this from upright is not stretched: rows are
// stretched, so a lying body would get wider, not taller.
const MAX_LEAN = Math.tan((30 * Math.PI) / 180);

// Half-widths, as fractions of the torso's length, for when the person mask
// cannot tell (no mask, or the limb rests against the body).
const HALF_WIDTH = { upper: 0.1, fore: 0.08, thigh: 0.17, calf: 0.11, waist: 0.3 };

const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (pair) => lerp(pair[0], pair[1], 0.5);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/**
 * Half the width of a limb, read off the person mask: from three places on
 * the line a→b, how far to either side the person goes on. The nearer edge
 * counts, since the other side may be resting against the body. Kept within
 * sensible limits of `estimate`, which is also the answer without a mask.
 */
export function limbHalfWidth(personAt, a, b, estimate) {
  if (!personAt) return estimate;
  const length = distance(a, b) || 1;
  const nx = -(b.y - a.y) / length;
  const ny = (b.x - a.x) / length;
  const step = estimate / 10;
  const found = [];
  for (const t of [0.3, 0.5, 0.7]) {
    const at = lerp(a, b, t);
    let nearest = Infinity;
    for (const side of [-1, 1]) {
      for (let d = 0; d <= estimate * 2.2; d += step) {
        if (personAt({ x: at.x + nx * d * side, y: at.y + ny * d * side }) < 0.5) {
          nearest = Math.min(nearest, d);
          break;
        }
      }
    }
    if (nearest < Infinity) found.push(nearest);
  }
  if (!found.length) return estimate;
  return Math.min(estimate * 1.6, Math.max(estimate * 0.6, median(found)));
}

/** The highest row of the person above `fromY`, between two x positions. */
export function personTop(personAt, xMin, xMax, fromY) {
  const step = 1 / 200;
  let top = fromY;
  let gap = 0;
  for (let y = fromY; y >= 0; y -= step) {
    let hit = false;
    for (let i = 0; i <= 8 && !hit; i += 1) hit = personAt({ x: xMin + ((xMax - xMin) * i) / 8, y }) >= 0.5;
    if (hit) {
      top = y;
      gap = 0;
    } else if ((gap += 1) > 4) break;
  }
  return top;
}

/**
 * The measurements of one body, in photo units. `landmarks` are the Pose
 * Landmarker's 33 points (x, y as fractions of the photo, plus visibility);
 * `personAt(point)` is the person mask, 0..1, or null. Parts that cannot be
 * seen come out as null or as empty lists, and their sliders do nothing.
 */
export function measureBody(landmarks, aspect, personAt = null) {
  const seen = (index) => {
    const l = landmarks[index];
    if (!l || (l.visibility ?? 1) < MIN_VISIBILITY) return null;
    if (l.x < -FRAME_SLACK || l.x > 1 + FRAME_SLACK || l.y < -FRAME_SLACK || l.y > 1 + FRAME_SLACK) return null;
    return { x: l.x * aspect, y: l.y };
  };
  const pair = (indices) => {
    const points = indices.map(seen);
    return points[0] && points[1] ? points : null;
  };
  const shoulders = pair(SHOULDER);
  const hips = pair(HIP);
  const spine = shoulders && hips ? { top: middle(shoulders), bottom: middle(hips) } : null;

  const sides = [0, 1].map((i) => ({
    shoulder: seen(SHOULDER[i]),
    elbow: seen(ELBOW[i]),
    wrist: seen(WRIST[i]),
    hip: seen(HIP[i]),
    knee: seen(KNEE[i]),
    ankle: seen(ANKLE[i]),
  }));
  // The torso's length is the yardstick; without hips or shoulders the next best thing stands in.
  let unit = 0;
  if (spine) unit = distance(spine.top, spine.bottom);
  if (!unit && shoulders) unit = distance(shoulders[0], shoulders[1]) * 1.4;
  if (!unit) unit = Math.max(0, ...sides.map((s) => (s.hip && s.knee ? distance(s.hip, s.knee) * 1.2 : 0)));
  if (!unit) return null;

  const limb = (kind, a, b, startAt, fade) => {
    if (!a || !b || distance(a, b) < unit * 0.1) return null;
    return { kind, a: lerp(a, b, startAt), b, fade, half: limbHalfWidth(personAt, a, b, HALF_WIDTH[kind] * unit) };
  };
  // An arm starts a little below the shoulder and a leg a little below the
  // hip, so the chest and the hips are not drawn towards the limb.
  const arms = sides.flatMap((s) => [limb("upper", s.shoulder, s.elbow, 0.25, 0.2), limb("fore", s.elbow, s.wrist, 0, 0.2)]).filter(Boolean);
  const legs = sides.flatMap((s) => [limb("thigh", s.hip, s.knee, 0.15, 0.2), limb("calf", s.knee, s.ankle, 0, 0.15)]).filter(Boolean);

  // The waist: the lower half of the torso, strongest about two thirds of the way down.
  let waist = null;
  if (spine && unit > 0) {
    const a = lerp(spine.top, spine.bottom, 0.5);
    const b = lerp(spine.top, spine.bottom, 0.9);
    waist = { kind: "waist", a, b, fade: 0.6, half: limbHalfWidth(personAt, a, b, HALF_WIDTH.waist * unit) };
  }

  // Seen from the side the two shoulders sit on top of each other: nothing to widen.
  const shoulderWidth = shoulders ? distance(shoulders[0], shoulders[1]) : 0;
  const shoulderLine = shoulders && shoulderWidth >= unit * 0.35 ? { points: shoulders, width: shoulderWidth } : null;

  // 增高: the rows from the hips to the soles, when the person stands upright.
  let stretch = null;
  if (hips) {
    const hipY = (hips[0].y + hips[1].y) / 2;
    const feet = [...ANKLE, ...HEEL, ...TOE].map(seen).filter(Boolean);
    const anklesSeen = ANKLE.some((index) => seen(index));
    const feetY = anklesSeen ? Math.min(1, Math.max(...feet.map((p) => p.y)) + unit * 0.03) : 1;
    const upright = !spine || (spine.bottom.y > spine.top.y && Math.abs(spine.bottom.x - spine.top.x) <= (spine.bottom.y - spine.top.y) * MAX_LEAN);
    // The top of the head: above the nose by about the nose's height above
    // the shoulders, and no lower than where the mask says the person ends.
    let headTop = 0;
    if (spine) {
      const nose = seen(NOSE);
      headTop = nose && nose.y < spine.top.y ? nose.y - (spine.top.y - nose.y) * 0.9 : spine.top.y - unit * 0.75;
      if (personAt) {
        const xs = shoulders.map((p) => p.x);
        const reach = Math.max(shoulderWidth, unit * 0.4) * 0.3;
        headTop = Math.min(headTop, personTop(personAt, Math.min(...xs) - reach, Math.max(...xs) + reach, spine.top.y));
      }
      headTop -= unit * 0.04;
    }
    headTop = Math.min(hipY, Math.max(0, headTop));
    const room = headTop + (1 - feetY);
    if (upright && feetY - hipY >= MIN_LEG_SPAN && room >= MIN_ROOM) stretch = { top: headTop, from: hipY, to: feetY };
  }

  return { unit, arms, legs, waist, shoulders: shoulderLine, stretch };
}

/** Which sliders have something to work on in these bodies. */
export function bodyParts(bodies) {
  const list = bodies || [];
  return {
    // Rows are stretched for the main person only (the first body).
    height: Boolean(list[0]?.stretch),
    waist: list.some((body) => body.waist),
    arm: list.some((body) => body.arms.length > 0),
    leg: list.some((body) => body.legs.length > 0),
    shoulder: list.some((body) => body.shoulders),
  };
}

const squeeze = (part, k) => ({ type: OP_SQUEEZE, x: part.a.x, y: part.a.y, bx: part.b.x, by: part.b.y, radius: part.half, k, fade: part.fade });

/**
 * The warp for these bodies and slider values, as operations for warpPoint():
 * one stretch of rows (增高, first in the list), squeezes along the waist,
 * arms and legs, and a push at each shoulder.
 * @param {object[]} bodies  from measureBody; the first is the main person
 * @param {{ height?: number, waist?: number, arm?: number, leg?: number, shoulder?: number }} body  slider values
 */
export function buildBodyOps(bodies, body) {
  const ops = [];
  const height = Math.max(0, body?.height || 0) / 100;
  const waist = Math.max(0, body?.waist || 0) / 100;
  const arm = Math.max(0, body?.arm || 0) / 100;
  const leg = Math.max(0, body?.leg || 0) / 100;
  const shoulder = (body?.shoulder || 0) / 100;
  if (!bodies?.length || [height, waist, arm, leg, shoulder].every((value) => value === 0)) return ops;

  const main = bodies[0].stretch;
  if (height > 0 && main) {
    const room = main.top + (1 - main.to);
    const grow = Math.min(height * HEIGHT_MAX * (main.to - main.from), room * HEIGHT_ROOM);
    // Head room and foot room give in proportion, so both are squeezed alike.
    ops.push({ type: OP_STRETCH, top: main.top, from: main.from, to: main.to, up: (grow * main.top) / room, down: (grow * (1 - main.to)) / room });
  }
  for (const one of bodies) {
    if (waist > 0 && one.waist) ops.push(squeeze(one.waist, waist * WAIST_MAX));
    if (arm > 0) for (const part of one.arms) ops.push(squeeze(part, arm * ARM_MAX));
    if (leg > 0) for (const part of one.legs) ops.push(squeeze(part, leg * LEG_MAX));
    // Positive widens the shoulders, negative narrows them.
    if (shoulder !== 0 && one.shoulders) {
      const { points, width } = one.shoulders;
      const centre = middle(points);
      for (const p of points) {
        const dx = (p.x - centre.x) / (width / 2);
        const dy = (p.y - centre.y) / (width / 2);
        const amount = shoulder * SHOULDER_MAX * width;
        // Centred a little outside the joint, on the round of the shoulder.
        ops.push({ type: OP_PUSH, x: p.x + dx * width * 0.1, y: p.y + dy * width * 0.1, radius: width * 0.4, dx: dx * amount, dy: dy * amount });
      }
    }
  }
  return ops;
}
