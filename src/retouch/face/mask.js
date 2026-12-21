// A small picture of where the skin and the eyes are, for the beauty stage.
//   red    skin: the face outline with eyes, brows and lips cut out
//   green  eyes
//   blue   under the eyes, where dark circles sit
// It is drawn large and shrunk, which softens every edge without the canvas
// `filter` property (not dependable on iOS Safari).
import {
  BLUSH_A, BLUSH_B, BROW_A, BROW_B, BROW_GAP, CHEEK_A, CHEEK_B, CHIN, CONTOUR_A, CONTOUR_B, EYE_A, EYE_B, FACE_OVAL, FOREHEAD, FOREHEAD_MIDDLE, INNER_LIPS,
  LID_CREASE_A, LID_CREASE_B, LIPS, LOWER_LID_A, LOWER_LID_B, MOUTH_CORNER_A, MOUTH_CORNER_B, NOSE_BRIDGE, SKIN_SAMPLES, SMILE_LINE_A, SMILE_LINE_B,
  UNDER_BROW_A, UNDER_BROW_B, UPPER_LID_A, UPPER_LID_B,
} from "./landmarks.js";

const DRAW_SIDE = 768;
const MASK_SIDE = 192;

function trace(ctx, landmarks, indices, width, height, grow = 1) {
  let cx = 0;
  let cy = 0;
  for (const index of indices) {
    cx += landmarks[index].x;
    cy += landmarks[index].y;
  }
  cx /= indices.length;
  cy /= indices.length;
  ctx.beginPath();
  indices.forEach((index, i) => {
    const x = (cx + (landmarks[index].x - cx) * grow) * width;
    const y = (cy + (landmarks[index].y - cy) * grow) * height;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

/** @returns {HTMLCanvasElement} the mask, in the photo's shape */
export function drawFaceMask(faceLandmarks, photoWidth, photoHeight) {
  const scale = DRAW_SIDE / Math.max(photoWidth, photoHeight);
  const big = document.createElement("canvas");
  big.width = Math.max(1, Math.round(photoWidth * scale));
  big.height = Math.max(1, Math.round(photoHeight * scale));
  const ctx = big.getContext("2d");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, big.width, big.height);
  for (const landmarks of faceLandmarks) {
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#ff0000";
    trace(ctx, landmarks, FACE_OVAL, big.width, big.height, 0.97);
    ctx.fill();
    ctx.fillStyle = "#000000";
    for (const [indices, grow] of [[EYE_A, 1.5], [EYE_B, 1.5], [BROW_A, 1.25], [BROW_B, 1.25], [LIPS, 1.15]]) {
      trace(ctx, landmarks, indices, big.width, big.height, grow);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = "#00ff00";
    for (const indices of [EYE_A, EYE_B]) {
      trace(ctx, landmarks, indices, big.width, big.height, 1.05);
      ctx.fill();
    }
    // Under each eye: a band below the lower lid, following the face's tilt.
    ctx.fillStyle = "#0000ff";
    const downX = (landmarks[CHIN].x - landmarks[FOREHEAD].x) * big.width;
    const downY = (landmarks[CHIN].y - landmarks[FOREHEAD].y) * big.height;
    const downLength = Math.hypot(downX, downY) || 1;
    for (const lid of [LOWER_LID_A, LOWER_LID_B]) {
      const points = lid.map((index) => ({ x: landmarks[index].x * big.width, y: landmarks[index].y * big.height }));
      const eyeWidth = Math.hypot(points[points.length - 1].x - points[0].x, points[points.length - 1].y - points[0].y);
      const shift = (p, by) => [p.x + (downX / downLength) * eyeWidth * by, p.y + (downY / downLength) * eyeWidth * by];
      ctx.beginPath();
      points.forEach((p, i) => (i === 0 ? ctx.moveTo(...shift(p, 0.16)) : ctx.lineTo(...shift(p, 0.16))));
      [...points].reverse().forEach((p) => ctx.lineTo(...shift(p, 0.62)));
      ctx.closePath();
      ctx.fill();
    }
  }
  const small = document.createElement("canvas");
  const shrink = MASK_SIDE / DRAW_SIDE;
  small.width = Math.max(1, Math.round(big.width * shrink));
  small.height = Math.max(1, Math.round(big.height * shrink));
  const sctx = small.getContext("2d");
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(big, 0, 0, small.width, small.height);
  big.width = 0;
  big.height = 0;
  return small;
}

/** The average colour of the cheeks of the first face, as [r, g, b] in 0..255. */
export function sampleSkinTone(source, photoWidth, photoHeight, landmarks) {
  const patch = Math.max(4, Math.round(Math.min(photoWidth, photoHeight) * 0.012));
  const canvas = document.createElement("canvas");
  canvas.width = SKIN_SAMPLES.length;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  SKIN_SAMPLES.forEach((index, i) => {
    const x = landmarks[index].x * photoWidth;
    const y = landmarks[index].y * photoHeight;
    ctx.drawImage(source, x - patch, y - patch, patch * 2, patch * 2, i, 0, 1, 1);
  });
  const data = ctx.getImageData(0, 0, canvas.width, 1).data;
  const tone = [0, 0, 0];
  for (let i = 0; i < SKIN_SAMPLES.length; i += 1) {
    tone[0] += data[i * 4];
    tone[1] += data[i * 4 + 1];
    tone[2] += data[i * 4 + 2];
  }
  return tone.map((v) => v / SKIN_SAMPLES.length);
}

const PERSON_SIDE = 640;
const PERSON_SOFT_SIDE = 96;

/**
 * The person mask as a picture in the photo's shape: how sure the model is
 * that the pixel is a person. Red is a softened copy (for moving the person
 * without tearing the background), green the model's own outline (for
 * blurring the background right up to the person). `values` is the model's confidence map.
 * Models differ in which way round they report it, so `inside` (a point on a
 * face, as fractions of the photo) decides: that point must come out as person.
 */
export function drawPersonMask(values, maskWidth, maskHeight, photoWidth, photoHeight, inside) {
  const ix = Math.min(maskWidth - 1, Math.max(0, Math.round(inside.x * maskWidth)));
  const iy = Math.min(maskHeight - 1, Math.max(0, Math.round(inside.y * maskHeight)));
  const invert = values[iy * maskWidth + ix] < 0.5;
  const raw = document.createElement("canvas");
  raw.width = maskWidth;
  raw.height = maskHeight;
  const rctx = raw.getContext("2d");
  const image = rctx.createImageData(maskWidth, maskHeight);
  for (let i = 0; i < values.length; i += 1) {
    const v = invert ? 1 - values[i] : values[i];
    image.data[i * 4] = Math.round(Math.min(1, Math.max(0, v)) * 255);
    image.data[i * 4 + 3] = 255;
  }
  rctx.putImageData(image, 0, 0);
  // Shrunk small and enlarged again: the model's outline is blocky, and a hard
  // outline tears whatever crosses it. The soft one lets the move fade out.
  const sized = (side) => {
    const scale = side / Math.max(photoWidth, photoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(photoWidth * scale));
    canvas.height = Math.max(1, Math.round(photoHeight * scale));
    return canvas;
  };
  const draw = (target, source) => {
    const ctx = target.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, target.width, target.height);
  };
  const soft = sized(PERSON_SOFT_SIDE);
  draw(soft, raw);
  const canvas = sized(PERSON_SIDE);
  draw(canvas, soft);
  const sharp = sized(PERSON_SIDE);
  draw(sharp, raw);
  const ctx = canvas.getContext("2d");
  const merged = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const outline = sharp.getContext("2d").getImageData(0, 0, sharp.width, sharp.height).data;
  for (let i = 0; i < merged.data.length; i += 4) merged.data[i + 1] = outline[i];
  ctx.putImageData(merged, 0, 0);
  sharp.width = 0;
  sharp.height = 0;
  raw.width = 0;
  raw.height = 0;
  soft.width = 0;
  soft.height = 0;
  return canvas;
}

const MAKEUP_DRAW_SIDE = 1536;
const MAKEUP_SIDE = 512;

/**
 * A second, finer mask for the mouth and cheeks.
 *   red    the mouth opening, where teeth show
 *   green  the lips
 *   blue   where blush goes, strongest at the middle of each cheek
 */
export function drawMakeupMask(faceLandmarks, photoWidth, photoHeight) {
  const scale = MAKEUP_DRAW_SIDE / Math.max(photoWidth, photoHeight);
  const big = document.createElement("canvas");
  big.width = Math.max(1, Math.round(photoWidth * scale));
  big.height = Math.max(1, Math.round(photoHeight * scale));
  const ctx = big.getContext("2d");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, big.width, big.height);
  for (const landmarks of faceLandmarks) {
    ctx.globalCompositeOperation = "lighter";
    const at = (index) => ({ x: landmarks[index].x * big.width, y: landmarks[index].y * big.height });
    const faceWidth = Math.hypot(at(CHEEK_B).x - at(CHEEK_A).x, at(CHEEK_B).y - at(CHEEK_A).y);
    for (const [a, b] of [BLUSH_A, BLUSH_B]) {
      const cx = (at(a).x + at(b).x) / 2;
      const cy = (at(a).y + at(b).y) / 2;
      const radius = faceWidth * 0.2;
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      glow.addColorStop(0, "rgba(0, 0, 255, 1)");
      glow.addColorStop(0.45, "rgba(0, 0, 255, 0.55)");
      glow.addColorStop(1, "rgba(0, 0, 255, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#00ff00";
    trace(ctx, landmarks, LIPS, big.width, big.height, 1);
    ctx.fill();
    // The mouth opening is not lip: clear it there, then mark it red.
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000000";
    trace(ctx, landmarks, INNER_LIPS, big.width, big.height, 1);
    ctx.fill();
    ctx.fillStyle = "#ff0000";
    trace(ctx, landmarks, INNER_LIPS, big.width, big.height, 1);
    ctx.fill();
  }
  const small = document.createElement("canvas");
  const shrink = MAKEUP_SIDE / MAKEUP_DRAW_SIDE;
  small.width = Math.max(1, Math.round(big.width * shrink));
  small.height = Math.max(1, Math.round(big.height * shrink));
  const sctx = small.getContext("2d");
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(big, 0, 0, small.width, small.height);
  big.width = 0;
  big.height = 0;
  return small;
}

// ── Masks for wrinkles, eye bags and eye make-up ────────────────────────────
// These cover only the part of the photo that holds the faces (`region`, see
// faceRegion in geometry.js), so a small face in a large photo still gets a
// fine mask.

const DETAIL_DRAW_SIDE = 2048;
const DETAIL_SIDE = 1024;
const SHADE_DRAW_SIDE = 768;
const SHADE_SIDE = 256;

function regionCanvas(region, photoWidth, photoHeight, side) {
  const width = region.width * photoWidth;
  const height = region.height * photoHeight;
  const scale = side / Math.max(width, height, 1);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function shrunk(big, ratio) {
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(big.width * ratio));
  small.height = Math.max(1, Math.round(big.height * ratio));
  const ctx = small.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(big, 0, 0, small.width, small.height);
  return small;
}

/**
 * Adds a shape whose edge fades out over `spread` pixels. The outline is
 * stroked at growing widths on a scratch canvas, each adding a little, which
 * gives a soft edge without the canvas `filter` property.
 *   path    draws the outline into the context it is given
 *   width   0 fills the shape; anything else strokes a line that wide
 */
function soften(ctx, scratch, path, colour, { spread, width = 0, strength = 1 }) {
  // Enough steps that a wide fade shows no rings.
  const steps = Math.max(4, Math.min(24, Math.ceil(spread / 3)));
  const sctx = scratch.getContext("2d");
  sctx.globalCompositeOperation = "source-over";
  sctx.fillStyle = "#000000";
  sctx.fillRect(0, 0, scratch.width, scratch.height);
  sctx.globalCompositeOperation = "lighter";
  sctx.lineJoin = "round";
  sctx.lineCap = "round";
  sctx.globalAlpha = 1 / steps;
  sctx.fillStyle = colour;
  sctx.strokeStyle = colour;
  for (let i = 0; i < steps; i += 1) {
    const grow = (2 * spread * i) / (steps - 1);
    path(sctx);
    if (!width) sctx.fill();
    if (width + grow > 0) {
      sctx.lineWidth = width + grow;
      sctx.stroke();
    }
  }
  sctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = strength;
  ctx.drawImage(scratch, 0, 0);
  ctx.globalAlpha = 1;
}

const polygon = (points, close = true) => (ctx) => {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  if (close) ctx.closePath();
};
const circle = (centre, radius) => (ctx) => {
  ctx.beginPath();
  ctx.arc(centre.x, centre.y, radius, 0, Math.PI * 2);
};
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const moved = (p, v, by) => ({ x: p.x + v.x * by, y: p.y + v.y * by });
const span = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const grown = (points, grow) => {
  const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  return points.map((p) => ({ x: cx + (p.x - cx) * grow, y: cy + (p.y - cy) * grow }));
};

// One face's landmarks as pixels of a region canvas, with the directions and
// sizes the shapes below are measured in.
function faceFrame(landmarks, region, canvas) {
  const at = (index) => ({ x: ((landmarks[index].x - region.x) / region.width) * canvas.width, y: ((landmarks[index].y - region.y) / region.height) * canvas.height });
  const all = (indices) => indices.map(at);
  const height = span(at(FOREHEAD), at(CHIN)) || 1;
  const up = { x: (at(FOREHEAD).x - at(CHIN).x) / height, y: (at(FOREHEAD).y - at(CHIN).y) / height };
  return { at, all, up, height, width: span(at(CHEEK_A), at(CHEEK_B)) };
}

const EYE_SIDES = [
  { upper: UPPER_LID_A, lower: LOWER_LID_A, crease: LID_CREASE_A, underBrow: UNDER_BROW_A },
  { upper: UPPER_LID_B, lower: LOWER_LID_B, crease: LID_CREASE_B, underBrow: UNDER_BROW_B },
];

/**
 * The fine mask, for marks that follow hair-thin features.
 *   red    the eyebrows
 *   green  a line along the upper lash line, thicker towards the outer corner
 *   blue   where the upper lashes are
 */
export function drawDetailMask(faceLandmarks, photoWidth, photoHeight, region) {
  const big = regionCanvas(region, photoWidth, photoHeight, DETAIL_DRAW_SIDE);
  const scratch = regionCanvas(region, photoWidth, photoHeight, DETAIL_DRAW_SIDE);
  const ctx = big.getContext("2d");
  for (const landmarks of faceLandmarks) {
    const face = faceFrame(landmarks, region, big);
    for (const brow of [BROW_A, BROW_B]) {
      soften(ctx, scratch, polygon(grown(face.all(brow), 1.12)), "#ff0000", { spread: face.width * 0.022 });
    }
    for (const eye of EYE_SIDES) {
      const lid = face.all(eye.upper);
      const eyeWidth = span(lid[0], lid[lid.length - 1]);
      const out = { x: (lid[0].x - lid[lid.length - 1].x) / (eyeWidth || 1), y: (lid[0].y - lid[lid.length - 1].y) / (eyeWidth || 1) };
      // t runs from the outer corner (0) to the inner one (1).
      const raised = (thick, thin, lean) => lid.map((p, i) => {
        const t = i / (lid.length - 1);
        const by = eyeWidth * (thick * (1 - t) + thin * t);
        return { x: p.x + (face.up.x + out.x * lean * (1 - t)) * by, y: p.y + (face.up.y + out.y * lean * (1 - t)) * by };
      });
      soften(ctx, scratch, polygon([...lid, ...raised(0.04, 0.014, 0).reverse()]), "#00ff00", { spread: eyeWidth * 0.012 });
      soften(ctx, scratch, polygon([...lid, ...raised(0.1, 0.045, 0.6).reverse()]), "#0000ff", { spread: eyeWidth * 0.02 });
    }
  }
  const small = shrunk(big, DETAIL_SIDE / DETAIL_DRAW_SIDE);
  big.width = 0;
  big.height = 0;
  scratch.width = 0;
  scratch.height = 0;
  return small;
}

/**
 * The soft mask, as raw bytes (a canvas cannot keep a fourth channel apart
 * from the other three).
 *   red    where wrinkles are looked for: forehead, between the brows, the
 *          outer corners of the eyes, the lines from nose to mouth
 *   green  the bags under the eyes
 *   blue   eye shadow, strongest at the lash line
 *   alpha  contour: below 128 is shaded (outer cheeks, jaw), above 128 is
 *          lit (bridge of the nose, middle of the forehead), 128 is neither
 * @returns {{ data: Uint8Array, width: number, height: number }}
 */
export function drawShadeMask(faceLandmarks, photoWidth, photoHeight, region) {
  const big = regionCanvas(region, photoWidth, photoHeight, SHADE_DRAW_SIDE);
  const contour = regionCanvas(region, photoWidth, photoHeight, SHADE_DRAW_SIDE);
  const scratch = regionCanvas(region, photoWidth, photoHeight, SHADE_DRAW_SIDE);
  const ctx = big.getContext("2d");
  const cctx = contour.getContext("2d");
  // Wrinkle zones first: the eyes, brows and lips are then cut out of them
  // before the other channels are drawn.
  for (const landmarks of faceLandmarks) {
    const face = faceFrame(landmarks, region, big);
    const w = face.width;
    const browTop = [300, 293, 334, 296, 336, 107, 66, 105, 63, 70].map((index) => moved(face.at(index), face.up, face.height * 0.035));
    const hairline = face.all([21, 54, 103, 67, 109, 10, 338, 297, 332, 284, 251]);
    soften(ctx, scratch, polygon(grown([...hairline, ...browTop], 0.9)), "#ff0000", { spread: w * 0.03 });
    soften(ctx, scratch, circle(face.at(BROW_GAP), w * 0.06), "#ff0000", { spread: w * 0.04 });
    for (const eye of EYE_SIDES) {
      const lid = face.all(eye.upper);
      const eyeWidth = span(lid[0], lid[lid.length - 1]);
      const centre = moved(lid[0], { x: lid[0].x - lid[lid.length - 1].x, y: lid[0].y - lid[lid.length - 1].y }, 0.36);
      soften(ctx, scratch, circle(centre, eyeWidth * 0.2), "#ff0000", { spread: eyeWidth * 0.2 });
    }
    for (const line of [SMILE_LINE_A, SMILE_LINE_B]) {
      soften(ctx, scratch, polygon(face.all(line), false), "#ff0000", { spread: w * 0.04, width: w * 0.05 });
    }
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "#000000";
  for (const landmarks of faceLandmarks) {
    const face = faceFrame(landmarks, region, big);
    for (const [indices, grow] of [[EYE_A, 1.35], [EYE_B, 1.35], [BROW_A, 1.15], [BROW_B, 1.15], [LIPS, 1.3]]) {
      polygon(grown(face.all(indices), grow))(ctx);
      ctx.fill();
    }
  }
  for (const landmarks of faceLandmarks) {
    const face = faceFrame(landmarks, region, big);
    const w = face.width;
    const down = { x: -face.up.x, y: -face.up.y };
    for (const eye of EYE_SIDES) {
      const lid = face.all(eye.upper);
      const eyeWidth = span(lid[0], lid[lid.length - 1]);
      // A crescent under the lower lid, deepest below the middle of the eye.
      const lower = face.all(eye.lower);
      const deep = (i) => 0.2 + 0.4 * Math.sin((Math.PI * i) / (lower.length - 1));
      const bag = [...lower.map((p) => moved(p, down, eyeWidth * 0.2)), ...lower.map((p, i) => moved(p, down, eyeWidth * deep(i))).reverse()];
      soften(ctx, scratch, polygon(bag), "#00ff00", { spread: eyeWidth * 0.1 });
      soften(ctx, scratch, polygon([...lid, ...face.all(eye.underBrow).reverse()]), "#0000ff", { spread: eyeWidth * 0.05, strength: 0.4 });
      soften(ctx, scratch, polygon([...lid, ...face.all(eye.crease).reverse()]), "#0000ff", { spread: eyeWidth * 0.06, strength: 0.6 });
    }
    // Contour, on its own canvas: red is shade, green is light.
    for (const [side, corner] of [[CONTOUR_A, MOUTH_CORNER_A], [CONTOUR_B, MOUTH_CORNER_B]]) {
      soften(cctx, scratch, polygon(face.all(side), false), "#ff0000", { spread: w * 0.07, width: w * 0.08 });
      const start = lerp(face.at(side[0]), face.at(side[2]), 0.5);
      soften(cctx, scratch, polygon([start, lerp(start, face.at(corner), 0.3)], false), "#ff0000", { spread: w * 0.07, width: w * 0.03, strength: 0.6 });
    }
    soften(cctx, scratch, polygon(face.all(NOSE_BRIDGE), false), "#00ff00", { spread: w * 0.03, width: w * 0.025 });
    soften(cctx, scratch, circle(face.at(FOREHEAD_MIDDLE), w * 0.06), "#00ff00", { spread: w * 0.14, strength: 0.8 });
  }
  const ratio = SHADE_SIDE / SHADE_DRAW_SIDE;
  const small = shrunk(big, ratio);
  const smallContour = shrunk(contour, ratio);
  const zones = small.getContext("2d").getImageData(0, 0, small.width, small.height).data;
  const light = smallContour.getContext("2d").getImageData(0, 0, small.width, small.height).data;
  const data = new Uint8Array(zones.length);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = zones[i];
    data[i + 1] = zones[i + 1];
    data[i + 2] = zones[i + 2];
    data[i + 3] = Math.max(1, Math.min(255, 128 + Math.round((light[i + 1] - light[i]) / 2)));
  }
  const result = { data, width: small.width, height: small.height };
  for (const canvas of [big, contour, scratch, small, smallContour]) {
    canvas.width = 0;
    canvas.height = 0;
  }
  return result;
}

/** The person mask's own outline (its green channel) as a function of a photo position. */
export function maskReader(canvas, aspect) {
  const { width, height } = canvas;
  // Read from a copy made for reading: the mask's own canvas is drawn for the GPU.
  const copy = document.createElement("canvas");
  copy.width = width;
  copy.height = height;
  const ctx = copy.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  copy.width = 0;
  copy.height = 0;
  return (p) => {
    const x = Math.round((p.x / aspect) * width - 0.5);
    const y = Math.round(p.y * height - 0.5);
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return data[(y * width + x) * 4 + 1] / 255;
  };
}
