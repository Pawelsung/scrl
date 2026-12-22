// Full-size export. A second, short-lived engine renders the working-size
// photo once and is thrown away, so the live preview canvas is never resized
// and only one full-size canvas exists at a time (iOS Safari's memory limit).
import { createEngine } from "./engine.js";

export const EXPORT_FORMATS = [
  { id: "jpeg", label: "JPEG", mime: "image/jpeg", extension: "jpg", quality: 0.95 },
  { id: "png", label: "PNG", mime: "image/png", extension: "png", quality: undefined },
];

export function exportFilename(name, format) {
  // A photo edited again keeps one suffix, not one per round.
  const base = String(name || "photo").replace(/\.[^.\\/]+$/, "").replace(/(-retouched)+$/, "").trim() || "photo";
  return `${base}-retouched.${format.extension}`;
}

const canvasToBlob = (canvas, mime, quality) =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Export produced no image"))), mime, quality);
  });

/**
 * @param {{ source: CanvasImageSource, width: number, height: number }} full
 * @param {object} params
 * @param {{ formatId?: string, view?: object, faces?: object, body?: object, paint?: Function, margins?: object }} [options]  view: see engine.render; faces: see engine.setFaces; body: see engine.setBody;
 *   paint(ctx, width, height, origin): draws on top of the finished picture (brush strokes, text and stickers,
 *   the border). Without it the engine's own pixels are encoded untouched.
 *   margins { left, top, right, bottom }: room left empty around the picture for paint to fill (the border);
 *   the picture then sits at origin { x, y } and the returned width × height is the whole image.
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
    const margins = options.margins || {};
    const origin = { x: Math.max(0, Math.round(margins.left || 0)), y: Math.max(0, Math.round(margins.top || 0)) };
    flat = document.createElement("canvas");
    flat.width = width + origin.x + Math.max(0, Math.round(margins.right || 0));
    flat.height = height + origin.y + Math.max(0, Math.round(margins.bottom || 0));
    const ctx = flat.getContext("2d");
    if (!ctx) throw new Error("Export could not be drawn");
    ctx.drawImage(canvas, origin.x, origin.y);
    // The engine's copy is not needed any more: free it before encoding, so
    // two full-size canvases are alive only for the copy itself.
    engine.destroy({ releaseContext: true });
    engine = null;
    canvas.width = 0;
    canvas.height = 0;
    options.paint(ctx, width, height, origin);
    const blob = await canvasToBlob(flat, format.mime, format.quality);
    return { blob, format, width: flat.width, height: flat.height };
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
