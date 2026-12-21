// A small picture of where the skin and the eyes are, for the beauty stage.
//   red    skin: the face outline with eyes, brows and lips cut out
//   green  eyes
// It is drawn large and shrunk, which softens every edge without the canvas
// `filter` property (not dependable on iOS Safari).
import { BROW_A, BROW_B, EYE_A, EYE_B, FACE_OVAL, LIPS, SKIN_SAMPLES } from "./landmarks.js";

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
