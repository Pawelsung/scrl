// Small previews for the filter panel: a square from the middle of the photo,
// drawn once per filter by a short-lived engine of its own, so the editor's
// canvas is never touched. Everything stays on this device.
import { createEngine } from "./engine/engine.js";
import { FILTERS } from "./engine/filters.js";
import { DEFAULT_FILTER_STRENGTH, NEUTRAL_PARAMS } from "./engine/params.js";

export const FILTER_THUMB_SIDE = 128; // pixels; shown at 64 CSS pixels, sharp on 2x screens

/**
 * @param {{ source: CanvasImageSource, width: number, height: number }} preview
 * @returns {Record<string, string>} filter id → image URL
 */
export function filterThumbnails(preview) {
  const side = FILTER_THUMB_SIDE;
  const square = Math.min(preview.width, preview.height);
  const source = document.createElement("canvas");
  source.width = side;
  source.height = side;
  source.getContext("2d").drawImage(preview.source, (preview.width - square) / 2, (preview.height - square) / 2, square, square, 0, 0, side, side);
  const canvas = document.createElement("canvas");
  const engine = createEngine(canvas, { preserveDrawingBuffer: true });
  try {
    engine.setPhoto(source, side, side);
    const urls = {};
    for (const entry of FILTERS) {
      engine.render({ ...NEUTRAL_PARAMS, filter: { id: entry.id, strength: DEFAULT_FILTER_STRENGTH } }, { width: side, height: side });
      urls[entry.id] = canvas.toDataURL("image/jpeg", 0.85);
    }
    return urls;
  } finally {
    engine.destroy({ releaseContext: true });
    source.width = 0;
    source.height = 0;
  }
}
