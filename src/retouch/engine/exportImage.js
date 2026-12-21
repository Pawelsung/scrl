// Full-size export. A second, short-lived engine renders the working-size
// photo once and is thrown away, so the live preview canvas is never resized
// and only one full-size canvas exists at a time (iOS Safari's memory limit).
import { createEngine } from "./engine.js";

export const EXPORT_FORMATS = [
  { id: "jpeg", label: "JPEG", mime: "image/jpeg", extension: "jpg", quality: 0.95 },
  { id: "png", label: "PNG", mime: "image/png", extension: "png", quality: undefined },
];

export function exportFilename(name, format) {
  const base = String(name || "photo").replace(/\.[^.\\/]+$/, "").trim() || "photo";
  return `${base}-retouched.${format.extension}`;
}

const canvasToBlob = (canvas, mime, quality) =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Export produced no image"))), mime, quality);
  });

/**
 * @param {{ source: CanvasImageSource, width: number, height: number }} full
 * @param {object} params
 * @param {{ formatId?: string, view?: object, faces?: object, body?: object, paint?: Function }} [options]  view: see engine.render; faces: see engine.setFaces; body: see engine.setBody;
 *   paint(ctx, width, height): draws on top of the finished picture (text and stickers). Without it the
 *   engine's own pixels are encoded untouched.
 */
export async function renderToBlob(full, params, options = {}) {
  const format = EXPORT_FORMATS.find((entry) => entry.id === options.formatId) || EXPORT_FORMATS[0];
  const canvas = document.createElement("canvas");
  let engine = createEngine(canvas, { preserveDrawingBuffer: true });
  let flat = null;
  try {
    engine.setPhoto(full.source, full.width, full.height);
    engine.setFaces(options.faces);
    engine.setBody(options.body);
    if (!engine.render(params, options.view)) throw new Error("Export could not be drawn");
    const { width, height } = canvas;
    if (!options.paint) {
      const blob = await canvasToBlob(canvas, format.mime, format.quality);
      return { blob, format, width, height };
    }
    flat = document.createElement("canvas");
    flat.width = width;
    flat.height = height;
    const ctx = flat.getContext("2d");
    if (!ctx) throw new Error("Export could not be drawn");
    ctx.drawImage(canvas, 0, 0);
    // The engine's copy is not needed any more: free it before encoding, so
    // two full-size canvases are alive only for the copy itself.
    engine.destroy({ releaseContext: true });
    engine = null;
    canvas.width = 0;
    canvas.height = 0;
    options.paint(ctx, width, height);
    const blob = await canvasToBlob(flat, format.mime, format.quality);
    return { blob, format, width, height };
  } finally {
    engine?.destroy({ releaseContext: true });
    canvas.width = 0;
    canvas.height = 0;
    if (flat) {
      flat.width = 0;
      flat.height = 0;
    }
  }
}
