// Crop, rotate, flip and straighten, as plain numbers so it can be tested.
//
// A crop is { x, y, width, height, rotate, flipX, flipY, straighten, ratio }.
// The photo is first mirrored (flipX: left-right, flipY: top-bottom), then
// turned clockwise by `rotate` (0, 90, 180 or 270), then tilted clockwise by
// `straighten` degrees about its centre and enlarged just enough that no blank
// corner shows. What is left is the "frame": it has the turned photo's size and
// is always full of photo. x, y, width and height are fractions (0..1) of that
// frame, so a crop box can never reach outside the photo. With no turn, mirror
// or tilt they are simply fractions of the photo.

export const MAX_STRAIGHTEN = 15;
export const STRAIGHTEN_STEP = 0.5;
/** Smallest crop box side, as a fraction of the frame. */
export const MIN_CROP_SIDE = 0.05;

export const CROP_RATIOS = [
  { id: "free", label: "自由", value: null },
  { id: "original", label: "原比例", value: null },
  { id: "1:1", label: "1:1", value: 1 },
  { id: "4:5", label: "4:5", value: 4 / 5 },
  { id: "3:4", label: "3:4", value: 3 / 4 },
  { id: "9:16", label: "9:16", value: 9 / 16 },
  { id: "16:9", label: "16:9", value: 16 / 9 },
];

export const NEUTRAL_CROP = Object.freeze({
  x: 0,
  y: 0,
  width: 1,
  height: 1,
  rotate: 0,
  flipX: false,
  flipY: false,
  straighten: 0,
  ratio: "free",
});

export const IDENTITY_MATRIX = Object.freeze([1, 0, 0, 0, 1, 0, 0, 0, 1]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finite = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
// Six decimals: far finer than a pixel, and it keeps undo snapshots comparable.
const tidy = (value) => Math.round(value * 1e6) / 1e6 || 0;

function normalizeRect(rect) {
  const width = clamp(finite(rect?.width, 1), MIN_CROP_SIDE, 1);
  const height = clamp(finite(rect?.height, 1), MIN_CROP_SIDE, 1);
  return {
    x: tidy(clamp(finite(rect?.x, 0), 0, 1 - width)),
    y: tidy(clamp(finite(rect?.y, 0), 0, 1 - height)),
    width: tidy(width),
    height: tidy(height),
  };
}

export function normalizeCrop(crop) {
  const turn = Math.round(finite(crop?.rotate, 0) / 90) * 90;
  const tilt = clamp(finite(crop?.straighten, 0), -MAX_STRAIGHTEN, MAX_STRAIGHTEN);
  return {
    ...normalizeRect(crop),
    rotate: ((turn % 360) + 360) % 360,
    flipX: Boolean(crop?.flipX),
    flipY: Boolean(crop?.flipY),
    straighten: Math.round(tilt * 10) / 10 || 0,
    ratio: CROP_RATIOS.some((entry) => entry.id === crop?.ratio) ? crop.ratio : "free",
  };
}

/** True when the crop leaves the photo exactly as it is. The ratio lock is not a change. */
export function isNeutralCrop(crop) {
  const c = normalizeCrop(crop);
  return c.x === 0 && c.y === 0 && c.width === 1 && c.height === 1 && c.rotate === 0 && !c.flipX && !c.flipY && c.straighten === 0;
}

/** Pixel size of the frame: the photo's, with the sides swapped by a quarter turn. */
export function frameSize(crop, photo) {
  const sideways = normalizeCrop(crop).rotate % 180 !== 0;
  return sideways ? { width: photo.height, height: photo.width } : { width: photo.width, height: photo.height };
}

/** How much a tilted photo is enlarged so it still fills a frame of its own size. */
export function coverScale(size, degrees) {
  const angle = (Math.abs(degrees) * Math.PI) / 180;
  if (!angle) return 1;
  const long = Math.max(size.width / size.height, size.height / size.width);
  return Math.cos(angle) + long * Math.sin(angle);
}

/** Width divided by height that a ratio choice asks for, in pixels; null when free. */
export function ratioValue(crop, photo) {
  const c = normalizeCrop(crop);
  if (c.ratio === "original") {
    const frame = frameSize(c, photo);
    return frame.width / frame.height;
  }
  return CROP_RATIOS.find((entry) => entry.id === c.ratio)?.value ?? null;
}

/** The same ratio for a box measured in frame fractions rather than pixels. */
export function boxAspect(crop, photo) {
  const ratio = ratioValue(crop, photo);
  if (!ratio) return null;
  const frame = frameSize(crop, photo);
  return (ratio * frame.height) / frame.width;
}

// Frame point (fractions) → photo point (fractions).
function framePointToPhoto(c, photo, frame, scale, fx, fy) {
  const angle = (-c.straighten * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const px = (fx - 0.5) * frame.width;
  const py = (fy - 0.5) * frame.height;
  // Undo the tilt and its enlargement.
  const qx = (px * cos - py * sin) / scale;
  const qy = (px * sin + py * cos) / scale;
  // Undo the quarter turns (exact, no trigonometry).
  let rx = qx;
  let ry = qy;
  if (c.rotate === 90) [rx, ry] = [qy, -qx];
  else if (c.rotate === 180) [rx, ry] = [-qx, -qy];
  else if (c.rotate === 270) [rx, ry] = [-qy, qx];
  if (c.flipX) rx = -rx;
  if (c.flipY) ry = -ry;
  return [rx / photo.width + 0.5, ry / photo.height + 0.5];
}

/**
 * What to hand the engine for a crop: the output size in pixels and the matrix
 * (3x3, column-major) that takes output uv to photo uv. `photoScale` is how
 * many output pixels one photo pixel covers.
 *   full  ignore the crop box and show the whole frame (the crop tool's view)
 */
export function cropView(crop, photo, { full = false } = {}) {
  const c = normalizeCrop(crop);
  if (isNeutralCrop(c)) {
    return { width: photo.width, height: photo.height, uvMatrix: [...IDENTITY_MATRIX], photoScale: 1 };
  }
  const frame = frameSize(c, photo);
  const scale = coverScale(frame, c.straighten);
  let box = full ? { x: 0, y: 0, width: 1, height: 1 } : c;
  let width;
  let height;
  const ratio = full ? null : ratioValue(c, photo);
  if (full) {
    ({ width, height } = frame);
  } else if (c.straighten === 0) {
    // Snap the box to whole pixels so the crop is a plain copy, not a resample.
    const left = clamp(Math.round(c.x * frame.width), 0, frame.width - 1);
    let top = clamp(Math.round(c.y * frame.height), 0, frame.height - 1);
    // The size is rounded on its own, so moving the box never changes it.
    width = clamp(Math.round(c.width * frame.width), 1, frame.width - left);
    height = clamp(Math.round(c.height * frame.height), 1, frame.height - top);
    if (ratio) {
      // A locked ratio is kept to the pixel where rounding would miss it by one.
      const wanted = Math.round(width / ratio);
      if (Math.abs(wanted - height) <= 1 && wanted >= 1 && wanted <= frame.height) {
        height = wanted;
        top = Math.min(top, frame.height - height);
      }
    }
    box = { x: left / frame.width, y: top / frame.height, width: width / frame.width, height: height / frame.height };
  } else {
    width = Math.max(1, Math.round((c.width * frame.width) / scale));
    height = Math.max(1, Math.round((c.height * frame.height) / scale));
    if (ratio && Math.abs(Math.round(width / ratio) - height) <= 1) height = Math.max(1, Math.round(width / ratio));
  }
  const at = (u, v) => framePointToPhoto(c, photo, frame, scale, box.x + u * box.width, box.y + v * box.height);
  const [ox, oy] = at(0, 0);
  const [ux, uy] = at(1, 0);
  const [vx, vy] = at(0, 1);
  return {
    width,
    height,
    uvMatrix: [ux - ox, uy - oy, 0, vx - ox, vy - oy, 0, ox, oy, 1],
    photoScale: full ? scale : 1,
  };
}

// ---- Editing the crop -------------------------------------------------------

/** Turns the picture a quarter turn; the crop box turns with it. direction: 1 clockwise, -1 the other way. */
export function rotateCrop(crop, direction, photo) {
  const c = normalizeCrop(crop);
  const clockwise = direction >= 0;
  const box = clockwise
    ? { x: 1 - c.y - c.height, y: c.x, width: c.height, height: c.width }
    : { x: c.y, y: 1 - c.x - c.width, width: c.height, height: c.width };
  let next = normalizeCrop({ ...c, ...box, rotate: c.rotate + (clockwise ? 90 : 270) });
  // The box is now lying the other way. 9:16 and 16:9 trade places; a ratio
  // with no such partner is fitted again inside the turned box.
  const swapped = { "9:16": "16:9", "16:9": "9:16" }[c.ratio];
  if (swapped) next.ratio = swapped;
  else if (photo && (c.ratio === "4:5" || c.ratio === "3:4")) next = { ...next, ...fitRatio(next, boxAspect(next, photo), next) };
  return next;
}

/** Mirrors the picture as it is shown now. axis "x": left-right, "y": top-bottom. */
export function flipCrop(crop, axis) {
  const c = normalizeCrop(crop);
  const sideways = c.rotate % 180 !== 0;
  // A mirror seen after a quarter turn is the photo's other mirror.
  const photoAxis = (axis === "x") !== sideways ? "flipX" : "flipY";
  return normalizeCrop({
    ...c,
    [photoAxis]: !c[photoAxis],
    x: axis === "x" ? 1 - c.x - c.width : c.x,
    y: axis === "y" ? 1 - c.y - c.height : c.y,
    // Mirrored, a clockwise tilt leans the other way.
    straighten: -c.straighten,
  });
}

/** The largest box of `aspect` (width / height, in frame fractions) inside `within`, centred on `rect`. */
export function fitRatio(rect, aspect, within = { x: 0, y: 0, width: 1, height: 1 }) {
  if (!aspect) return normalizeRect(rect);
  const width = Math.min(within.width, within.height * aspect);
  const height = width / aspect;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return normalizeRect({
    x: clamp(cx - width / 2, within.x, within.x + within.width - width),
    y: clamp(cy - height / 2, within.y, within.y + within.height - height),
    width,
    height,
  });
}

export function moveCrop(rect, dx, dy) {
  return normalizeRect({ ...rect, x: clamp(rect.x + dx, 0, 1 - rect.width), y: clamp(rect.y + dy, 0, 1 - rect.height) });
}

/**
 * Drags an edge or corner. `handle` names the sides that move: "n", "s", "e",
 * "w" or a corner such as "ne". dx and dy are in frame fractions. With an
 * aspect the box keeps it: a corner grows from the opposite corner, an edge
 * from the middle of the opposite edge.
 */
export function resizeCrop(rect, handle, dx, dy, { aspect = null, min = MIN_CROP_SIDE } = {}) {
  const west = handle.includes("w");
  const east = handle.includes("e");
  const north = handle.includes("n");
  const south = handle.includes("s");
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;

  if (!aspect) {
    if (west) left = clamp(left + dx, 0, right - min);
    if (east) right = clamp(right + dx, left + min, 1);
    if (north) top = clamp(top + dy, 0, bottom - min);
    if (south) bottom = clamp(bottom + dy, top + min, 1);
    return normalizeRect({ x: left, y: top, width: right - left, height: bottom - top });
  }

  const minWidth = Math.max(min, min * aspect);
  const horizontal = west || east;
  const vertical = north || south;
  const wantWidth = rect.width + (east ? dx : west ? -dx : 0);
  const wantHeight = rect.height + (south ? dy : north ? -dy : 0);
  let width;
  if (horizontal && vertical) {
    // Follow whichever direction the finger moved further.
    width = Math.max(wantWidth, wantHeight * aspect);
    const roomX = west ? right : 1 - left;
    const roomY = north ? bottom : 1 - top;
    width = clamp(width, Math.min(minWidth, roomX, roomY * aspect), Math.min(roomX, roomY * aspect));
    const height = width / aspect;
    if (west) left = right - width;
    if (north) top = bottom - height;
    return normalizeRect({ x: left, y: top, width, height });
  }
  if (horizontal) {
    const cy = (top + bottom) / 2;
    const roomX = west ? right : 1 - left;
    const roomY = 2 * Math.min(cy, 1 - cy);
    width = clamp(wantWidth, Math.min(minWidth, roomX, roomY * aspect), Math.min(roomX, roomY * aspect));
    const height = width / aspect;
    return normalizeRect({ x: west ? right - width : left, y: cy - height / 2, width, height });
  }
  const cx = (left + right) / 2;
  const roomY = north ? bottom : 1 - top;
  const roomX = 2 * Math.min(cx, 1 - cx);
  width = clamp(wantHeight * aspect, Math.min(minWidth, roomX, roomY * aspect), Math.min(roomX, roomY * aspect));
  const height = width / aspect;
  return normalizeRect({ x: cx - width / 2, y: north ? bottom - height : top, width, height });
}
