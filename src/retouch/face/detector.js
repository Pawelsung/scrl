// Face detection, on this device. The MediaPipe runtime and model are served
// from this site (public/retouch/face) and fetched the first time they are
// needed; nothing is sent anywhere.
import { faceRegion, headShape, measureFace } from "./geometry.js";
import { LANDMARK_COUNT } from "./landmarks.js";
import { drawDetailMask, drawFaceMask, drawMakeupMask, drawPersonMask, drawShadeMask, maskReader, sampleSkinTone } from "./mask.js";

const ASSET_BASE = `${import.meta.env.BASE_URL}retouch/face`;
const MAX_FACES = 4;

let landmarkerPromise = null;
let segmenterPromise = null;

function loadSegmenter() {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { ImageSegmenter, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(`${ASSET_BASE}/wasm`);
      return ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${ASSET_BASE}/selfie_segmenter.tflite`, delegate: "CPU" },
        runningMode: "IMAGE",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    })();
    segmenterPromise.catch(() => {
      segmenterPromise = null;
    });
  }
  return segmenterPromise;
}

/**
 * Where the people are, so face shaping can leave the background alone.
 * Optional: without it the shaping still works, and bends what is beside the
 * face. `inside` is a point known to be on a person, as fractions of the photo.
 */
export async function segmentPerson(image, inside) {
  try {
    const segmenter = await loadSegmenter();
    const result = segmenter.segment(image.source);
    const masks = result.confidenceMasks || [];
    const mask = masks[masks.length - 1];
    if (!mask) return null;
    const canvas = drawPersonMask(mask.getAsFloat32Array(), mask.width, mask.height, image.width, image.height, inside);
    result.close?.();
    return canvas;
  } catch (err) {
    console.warn("Person segmentation failed; face shaping will also move the background.", err);
    return null;
  }
}

function loadLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(`${ASSET_BASE}/wasm`);
      return FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${ASSET_BASE}/face_landmarker.task`, delegate: "CPU" },
        runningMode: "IMAGE",
        numFaces: MAX_FACES,
      });
    })();
    // A failed download can be retried by asking again.
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

/**
 * Finds the faces in a photo.
 * @param {{ source: CanvasImageSource, width: number, height: number }} image
 * @returns {Promise<null | { faces: object[], mask: HTMLCanvasElement, person: HTMLCanvasElement | null, skinTone: number[], faceWidth: number }>}
 *          null when the photo has no face
 */
export async function detectFaces(image) {
  const landmarker = await loadLandmarker();
  const result = landmarker.detect(image.source);
  const found = (result.faceLandmarks || []).filter((landmarks) => landmarks.length >= LANDMARK_COUNT);
  if (!found.length) return null;
  const aspect = image.width / image.height;
  const faces = found.map((landmarks) => measureFace(landmarks, aspect));
  const nose = found[0][4];
  const region = faceRegion(found);
  const person = await segmentPerson(image, { x: nose.x, y: nose.y });
  // Small head needs the head's outline, hair included: read off the mask.
  const personAt = person ? maskReader(person, aspect) : null;
  for (const face of faces) face.head = headShape(face, personAt);
  return {
    faces,
    person,
    mask: drawFaceMask(found, image.width, image.height),
    makeup: drawMakeupMask(found, image.width, image.height),
    // Finer masks that cover `region` only: eye make-up, wrinkles, contour.
    region,
    detail: drawDetailMask(found, image.width, image.height, region),
    shade: drawShadeMask(found, image.width, image.height, region),
    skinTone: sampleSkinTone(image.source, image.width, image.height, found[0]),
    // The largest face sets how wide the skin smoothing reaches.
    faceWidth: Math.max(...faces.map((face) => face.width)),
  };
}
