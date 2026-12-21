// Brush strokes painted on the photo, as plain numbers so it can be tested.
//
// A stroke is { tool, size, points } plus `strength` (mosaic and blur) or
// `color` (doodle). `points` is a flat list x0, y0, x1, y1, … in photo units
// (y runs 0..1 down the photo, x runs 0..aspect across it, the same units as
// heal.js and overlays.js) and `size` is the line's width as a fraction of the
// photo's height. Strokes are stuck to the photo, so cropping, turning or
// mirroring it carries them along, and the preview and the full-size export
// read the same numbers. Drawing is in brushDraw.js.
//
//   mosaic  the retouched picture under the line, as colour blocks
//   blur    the same, blurred
//   doodle  a line in one colour
//   erase   rubs out whatever earlier strokes painted under it

export const BRUSH_TOOLS = ["mosaic", "blur", "doodle", "erase"];
export const MAX_STROKES = 150;
export const MAX_STROKE_POINTS = 300;
export const DEFAULT_DOODLE_COLOR = "#e5484d";
export const DOODLE_SWATCHES = ["#ffffff", "#000000", "#e5484d", "#f5a623", "#30a46c", "#3e63dd"];

export const DEFAULT_BRUSH = Object.freeze({
  tool: "mosaic",
  // The size slider (1..100) is remembered per tool: a doodle line is far
  // thinner than a mosaic brush.
  sizes: Object.freeze({ mosaic: 30, blur: 30, doodle: 20, erase: 30 }),
  strengths: Object.freeze({ mosaic: 40, blur: 40 }),
  color: DEFAULT_DOODLE_COLOR,
});

const SIZE_MIN = 0.001;
const SIZE_MAX = 0.3;
// Line width at the two ends of the size slider, as fractions of the photo's height.
const WIDTHS = { mosaic: [0.01, 0.2], blur: [0.01, 0.2], erase: [0.01, 0.2], doodle: [0.002, 0.05] };
// Side of a mosaic block, and reach of a blur, at the two ends of the strength slider.
const MOSAIC_CELL = [0.006, 0.05];
const BLUR_RADIUS = [0.004, 0.04];
const HEX = /^#[0-9a-f]{6}$/i;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const slider = (value, fallback) => clamp(Math.round(Number(value) || fallback), 1, 100);
const along = ([from, to], value) => from + ((to - from) * (value - 1)) / 99;
// Four decimals: a quarter of a pixel on a 4000px photo, and a short number to store.
const tidy = (value) => Math.round(value * 1e4) / 1e4 || 0;

export const isEffect = (tool) => tool === "mosaic" || tool === "blur";

/** The size slider (1..100) as a line width, in photo heights. */
export function brushWidth(tool, size) {
  return along(WIDTHS[tool] || WIDTHS.mosaic, slider(size, 30));
}

/** Side of a mosaic block for a strength (1..100), in photo heights. */
export const mosaicCell = (strength) => along(MOSAIC_CELL, slider(strength, 40));
/** Reach of the blur for a strength (1..100), in photo heights. */
export const blurRadius = (strength) => along(BLUR_RADIUS, slider(strength, 40));

// ---- Points -----------------------------------------------------------------

/**
 * Adds a point to a stroke being drawn unless it is closer than `minDistance`
 * to the last one. Returns true when it was added.
 */
export function appendPoint(points, x, y, minDistance = 0) {
  const n = points.length;
  if (n >= 2 && Math.hypot(x - points[n - 2], y - points[n - 1]) < minDistance) return false;
  points.push(x, y);
  return true;
}

/**
 * Ramer–Douglas–Peucker: drops the points that lie within `tolerance` of the
 * line through their neighbours. The ends are always kept.
 */
export function simplifyPoints(points, tolerance) {
  const count = points.length >> 1;
  if (count <= 2 || !(tolerance > 0)) return points.slice(0, count * 2);
  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;
  const stack = [[0, count - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const ax = points[first * 2];
    const ay = points[first * 2 + 1];
    const dx = points[last * 2] - ax;
    const dy = points[last * 2 + 1] - ay;
    const length = Math.hypot(dx, dy);
    let worst = 0;
    let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const px = points[i * 2] - ax;
      const py = points[i * 2 + 1] - ay;
      const distance = length ? Math.abs(px * dy - py * dx) / length : Math.hypot(px, py);
      if (distance > worst) {
        worst = distance;
        index = i;
      }
    }
    if (index >= 0 && worst > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out = [];
  for (let i = 0; i < count; i += 1) if (keep[i]) out.push(points[i * 2], points[i * 2 + 1]);
  return out;
}

/** At most `max` points, evenly picked along the stroke; both ends are kept. */
export function limitPoints(points, max = MAX_STROKE_POINTS) {
  const count = points.length >> 1;
  if (count <= max) return points.slice(0, count * 2);
  if (max < 2) return points.slice(0, 2);
  const out = [];
  for (let i = 0; i < max; i += 1) {
    const from = Math.round((i * (count - 1)) / (max - 1));
    out.push(points[from * 2], points[from * 2 + 1]);
  }
  return out;
}

// ---- Strokes ----------------------------------------------------------------

// Strokes that already went through normalizeStroke. They are frozen and
// handed back as they are, so the undo history shares one copy of each stroke
// instead of holding a fresh copy of every stroke in every step.
const known = new WeakSet();

function normalizeStroke(stroke) {
  if (stroke && known.has(stroke)) return stroke;
  if (!BRUSH_TOOLS.includes(stroke?.tool) || !Array.isArray(stroke.points)) return null;
  const points = [];
  for (let i = 0; i + 1 < stroke.points.length; i += 2) {
    const x = Number(stroke.points[i]);
    const y = Number(stroke.points[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    // A stroke may run a little off the photo; nothing sane is further than this.
    points.push(tidy(clamp(x, -1, 9)), tidy(clamp(y, -1, 2)));
  }
  if (points.length < 2) return null;
  const size = Number(stroke.size);
  const clean = {
    tool: stroke.tool,
    size: tidy(clamp(Number.isFinite(size) && size > 0 ? size : brushWidth(stroke.tool, 30), SIZE_MIN, SIZE_MAX)),
  };
  if (isEffect(stroke.tool)) clean.strength = slider(stroke.strength, 40);
  if (stroke.tool === "doodle") clean.color = typeof stroke.color === "string" && HEX.test(stroke.color) ? stroke.color.toLowerCase() : DEFAULT_DOODLE_COLOR;
  clean.points = Object.freeze(limitPoints(points));
  Object.freeze(clean);
  known.add(clean);
  return clean;
}

export function normalizeStrokes(list) {
  if (!Array.isArray(list)) return [];
  const clean = [];
  for (const item of list) {
    const stroke = normalizeStroke(item);
    if (stroke) clean.push(stroke);
  }
  // The page stops taking strokes at the limit; this is only a backstop.
  return clean.slice(-MAX_STROKES);
}

/**
 * A finished stroke from the points a pointer left behind: thinned so that
 * nothing visible is lost, then cut to the point limit. `brush` is the page's
 * brush setting (DEFAULT_BRUSH's shape). Returns null for an empty stroke.
 */
export function finishStroke(brush, rawPoints) {
  const tool = BRUSH_TOOLS.includes(brush?.tool) ? brush.tool : DEFAULT_BRUSH.tool;
  const size = brushWidth(tool, brush?.sizes?.[tool]);
  return normalizeStroke({
    tool,
    size,
    strength: brush?.strengths?.[tool],
    color: brush?.color,
    points: simplifyPoints(rawPoints, Math.max(size * 0.04, 0.0004)),
  });
}

/** The box a stroke covers in photo units, its width included. */
export function strokeBox(stroke) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i + 1 < stroke.points.length; i += 2) {
    left = Math.min(left, stroke.points[i]);
    right = Math.max(right, stroke.points[i]);
    top = Math.min(top, stroke.points[i + 1]);
    bottom = Math.max(bottom, stroke.points[i + 1]);
  }
  const half = stroke.size / 2;
  return { left: left - half, top: top - half, right: right + half, bottom: bottom + half };
}

const boxesMeet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** True when an eraser stroke could rub out part of one of `strokes`. */
export function eraserTouches(strokes, eraser) {
  const box = strokeBox(eraser);
  return strokes.some((stroke) => stroke.tool !== "erase" && boxesMeet(strokeBox(stroke), box));
}

/**
 * The pixel box a stroke covers on a surface, cut to `region` (the picture's
 * own box on that surface), or null when it lies outside. `toSurface` is
 * overlays.photoToSurface's matrix.
 */
export function strokeBounds(stroke, toSurface, region) {
  const box = strokeBox(stroke);
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const [x, y] of [[box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom]]) {
    const sx = toSurface[0] * x + toSurface[2] * y + toSurface[4];
    const sy = toSurface[1] * x + toSurface[3] * y + toSurface[5];
    left = Math.min(left, sx);
    right = Math.max(right, sx);
    top = Math.min(top, sy);
    bottom = Math.max(bottom, sy);
  }
  // One pixel more all round, for the line's soft edge.
  const x0 = Math.max(region.x, Math.floor(left) - 1);
  const y0 = Math.max(region.y, Math.floor(top) - 1);
  const x1 = Math.min(region.x + region.width, Math.ceil(right) + 1);
  const y1 = Math.min(region.y + region.height, Math.ceil(bottom) + 1);
  if (!(x1 > x0 && y1 > y0)) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// ---- Mosaic and blur ----------------------------------------------------------

/**
 * How a surface is turned into the picture a mosaic or blur stroke shows.
 * `unit` is how many surface pixels the photo's height covers, so the preview
 * and the export get the same blocks for their size.
 *   mosaic  the picture shrunk to cols × rows, shown again without smoothing
 *   blur    the picture shrunk to cols × rows, box-blurred by `radius` (small
 *           pixels) and shown again smoothed
 */
export function effectPlan(tool, strength, width, height, unit) {
  if (tool === "mosaic") {
    const cell = Math.max(2, mosaicCell(strength) * unit);
    return { key: `mosaic:${slider(strength, 40)}`, cols: Math.max(1, Math.round(width / cell)), rows: Math.max(1, Math.round(height / cell)), radius: 0, smooth: false };
  }
  const reach = Math.max(1, blurRadius(strength) * unit);
  // Blurring is done on a copy small enough that the reach is about 3 pixels.
  const shrink = Math.max(1, reach / 3);
  return {
    key: `blur:${slider(strength, 40)}`,
    cols: Math.max(1, Math.round(width / shrink)),
    rows: Math.max(1, Math.round(height / shrink)),
    radius: Math.max(1, Math.round(reach / shrink)),
    smooth: true,
  };
}

/**
 * Box blur of RGBA pixels, in place, run `passes` times (three is close to a
 * Gaussian). Pixels past the edge repeat the edge.
 */
export function boxBlur(data, width, height, radius, passes = 3) {
  const r = Math.max(0, Math.round(radius));
  if (!r || !(width > 0 && height > 0)) return data;
  const span = r * 2 + 1;
  const line = new Float32Array(Math.max(width, height) * 4);
  const run = (count, start, step) => {
    // One row or column: a sliding sum of `span` pixels.
    for (let c = 0; c < 4; c += 1) {
      let sum = 0;
      for (let k = -r; k <= r; k += 1) sum += data[start + clamp(k, 0, count - 1) * step + c];
      for (let i = 0; i < count; i += 1) {
        line[i * 4 + c] = sum / span;
        sum += data[start + Math.min(count - 1, i + r + 1) * step + c] - data[start + Math.max(0, i - r) * step + c];
      }
    }
    for (let i = 0; i < count; i += 1) for (let c = 0; c < 4; c += 1) data[start + i * step + c] = line[i * 4 + c];
  };
  for (let pass = 0; pass < passes; pass += 1) {
    for (let y = 0; y < height; y += 1) run(width, y * width * 4, 4);
    for (let x = 0; x < width; x += 1) run(height, x * 4, width * 4);
  }
  return data;
}
