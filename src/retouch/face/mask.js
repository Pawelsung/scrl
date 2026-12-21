// A small picture of where the skin and the eyes are, for the beauty stage.
//   red    skin: the face outline with eyes, brows and lips cut out
//   green  eyes
//   blue   under the eyes, where dark circles sit
// It is drawn large and shrunk, which softens every edge without the canvas
// `filter` property (not dependable on iOS Safari).
import { BLUSH_A, BLUSH_B, BROW_A, BROW_B, CHEEK_A, CHEEK_B, CHIN, EYE_A, EYE_B, FACE_OVAL, FOREHEAD, INNER_LIPS, LIPS, LOWER_LID_A, LOWER_LID_B, SKIN_SAMPLES } from "./landmarks.js";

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
