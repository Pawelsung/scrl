// Body detection, on this device, for the shaping tool. Like the face
// detector it loads its model (public/retouch/body) the first time it is
// needed and shares the MediaPipe runtime in public/retouch/face/wasm;
// nothing is sent anywhere.
import { segmentPerson } from "../face/detector.js";
import { maskReader } from "../face/mask.js";
import { bodyParts, measureBody } from "./geometry.js";
import { HIP, LANDMARK_COUNT, NOSE, SHOULDER } from "./landmarks.js";

const BASE = `${import.meta.env.BASE_URL}retouch`;
// Each body costs up to eleven warp operations; two leave room for the faces.
export const MAX_BODIES = 2;

let landmarkerPromise = null;

function loadLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const { PoseLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(`${BASE}/face/wasm`);
      return PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${BASE}/body/pose_landmarker_lite.task`, delegate: "CPU" },
        runningMode: "IMAGE",
        numPoses: MAX_BODIES,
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
 * Finds the bodies in a photo.
 * @param {{ source: CanvasImageSource, width: number, height: number }} image
 * @param {{ person?: HTMLCanvasElement | null }} [known]  the person mask, when face detection has already made it
 * @returns {Promise<null | { bodies: object[], person: HTMLCanvasElement | null, parts: object }>}
 *          null when the photo has no body that can be shaped
 */
export async function detectBodies(image, known = {}) {
  const landmarker = await loadLandmarker();
  const result = landmarker.detect(image.source);
  const found = (result.landmarks || []).filter((landmarks) => landmarks.length >= LANDMARK_COUNT);
  result.close?.();
  if (!found.length) return null;
  const aspect = image.width / image.height;
  // A point that is certainly on a person, for the mask: between the
  // shoulders or hips when they can be seen (true of a back view too).
  const first = found[0];
  const sure = [SHOULDER, HIP].find((pair) => pair.every((index) => first[index].visibility >= 0.5));
  const inside = sure ? { x: (first[sure[0]].x + first[sure[1]].x) / 2, y: (first[sure[0]].y + first[sure[1]].y) / 2 } : { x: first[NOSE].x, y: first[NOSE].y };
  const person = known.person || (await segmentPerson(image, inside));
  const personAt = person ? maskReader(person, aspect) : null;
  const bodies = found
    .map((landmarks) => measureBody(landmarks, aspect, personAt))
    .filter(Boolean)
    // The biggest person first: rows are stretched for that one.
    .sort((a, b) => b.unit - a.unit);
  const parts = bodyParts(bodies);
  if (!Object.values(parts).some(Boolean)) return null;
  return { bodies, person, parts };
}
