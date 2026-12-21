// Face detection, on this device. The MediaPipe runtime and model are served
// from this site (public/retouch/face) and fetched the first time they are
// needed; nothing is sent anywhere.
import { measureFace } from "./geometry.js";
import { LANDMARK_COUNT } from "./landmarks.js";
import { drawFaceMask, sampleSkinTone } from "./mask.js";

const ASSET_BASE = `${import.meta.env.BASE_URL}retouch/face`;
const MAX_FACES = 4;

let landmarkerPromise = null;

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
 * @returns {Promise<null | { faces: object[], mask: HTMLCanvasElement, skinTone: number[], faceWidth: number }>}
 *          null when the photo has no face
 */
export async function detectFaces(image) {
  const landmarker = await loadLandmarker();
  const result = landmarker.detect(image.source);
  const found = (result.faceLandmarks || []).filter((landmarks) => landmarks.length >= LANDMARK_COUNT);
  if (!found.length) return null;
  const aspect = image.width / image.height;
  const faces = found.map((landmarks) => measureFace(landmarks, aspect));
  return {
    faces,
    mask: drawFaceMask(found, image.width, image.height),
    skinTone: sampleSkinTone(image.source, image.width, image.height, found[0]),
    // The largest face sets how wide the skin smoothing reaches.
    faceWidth: Math.max(...faces.map((face) => face.width)),
  };
}
