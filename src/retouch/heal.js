// Manual repair: spots the user tapped, each filled from the skin around it.
// A spot is { x, y, r } in photo units (y runs 0..1 down the photo, x runs
// 0..aspect across it), the same units as the face geometry. The fill itself
// is in the geometry shader (engine/shaders.js).
export const MAX_HEAL_SPOTS = 48;
export const HEAL_RADIUS_MIN = 0.004;
export const HEAL_RADIUS_MAX = 0.04;
export const DEFAULT_BRUSH_SIZE = 30;
// The ring the fill is read from sits this far outside the spot.
export const HEAL_RING = 1.2;

/** The brush slider (1..100) as a spot radius. */
export function brushRadius(size) {
  const t = Math.min(100, Math.max(1, Number(size) || DEFAULT_BRUSH_SIZE)) / 100;
  return HEAL_RADIUS_MIN + (HEAL_RADIUS_MAX - HEAL_RADIUS_MIN) * t;
}

export function normalizeHeal(spots) {
  if (!Array.isArray(spots)) return [];
  const clean = [];
  for (const spot of spots) {
    const x = Number(spot?.x);
    const y = Number(spot?.y);
    const r = Number(spot?.r);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r)) continue;
    clean.push({ x, y, r: Math.min(HEAL_RADIUS_MAX, Math.max(HEAL_RADIUS_MIN, r)) });
  }
  // When there are too many, the oldest go.
  return clean.slice(-MAX_HEAL_SPOTS);
}

/**
 * Where on the photo a tap landed, or null when it missed the picture.
 * `rect` is the on-screen box of the picture (after zoom and pan), `aspect`
 * the photo's width / height, and `uvMatrix` (3x3, column-major, optional)
 * the crop's map from what is shown to the whole photo.
 */
export function tapToPhoto(clientX, clientY, rect, aspect, uvMatrix) {
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const fx = (clientX - rect.left) / rect.width;
  const fy = (clientY - rect.top) / rect.height;
  if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return null;
  const m = uvMatrix;
  const u = m ? m[0] * fx + m[3] * fy + m[6] : fx;
  const v = m ? m[1] * fx + m[4] * fy + m[7] : fy;
  if (u < 0 || v < 0 || u > 1 || v > 1) return null;
  return { x: u * aspect, y: v };
}

/** The spots packed for the shader's vec4 array. */
export function packHealSpots(spots) {
  const data = new Float32Array(MAX_HEAL_SPOTS * 4);
  spots.slice(-MAX_HEAL_SPOTS).forEach((spot, i) => data.set([spot.x, spot.y, spot.r, 0], i * 4));
  return { data, count: Math.min(spots.length, MAX_HEAL_SPOTS) };
}
