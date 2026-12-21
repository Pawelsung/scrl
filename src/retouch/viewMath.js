// Zooming and panning the preview, as plain numbers so it can be tested.
// A view is { zoom, x, y }: zoom 1 fits the photo in the viewport; x and y move
// the photo's centre away from the viewport's centre, in screen pixels.

export const MIN_VIEW_ZOOM = 1;
export const MAX_VIEW_ZOOM = 8;
export const FIT_VIEW = Object.freeze({ zoom: 1, x: 0, y: 0 });

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** The scale that fits a photo inside a viewport with some padding. */
export function fitScale(photo, viewport, padding = 0) {
  const w = viewport.width - padding * 2;
  const h = viewport.height - padding * 2;
  if (!(photo.width > 0 && photo.height > 0 && w > 0 && h > 0)) return 0;
  return Math.min(w / photo.width, h / photo.height);
}

/** Keeps the photo from being dragged out of the viewport. */
export function clampView(view, photo, viewport, padding = 0) {
  const zoom = clamp(view.zoom, MIN_VIEW_ZOOM, MAX_VIEW_ZOOM);
  const scale = fitScale(photo, viewport, padding) * zoom;
  const maxX = Math.max(0, (photo.width * scale - (viewport.width - padding * 2)) / 2);
  const maxY = Math.max(0, (photo.height * scale - (viewport.height - padding * 2)) / 2);
  // "|| 0" turns a negative zero from an undraggable axis into plain 0.
  return { zoom, x: clamp(view.x, -maxX, maxX) || 0, y: clamp(view.y, -maxY, maxY) || 0 };
}

/**
 * Zooms by `factor` while the point under the cursor or between the fingers
 * stays put. `point` is measured from the viewport's centre.
 */
export function zoomAt(view, factor, point, photo, viewport, padding = 0) {
  const zoom = clamp(view.zoom * factor, MIN_VIEW_ZOOM, MAX_VIEW_ZOOM);
  const ratio = zoom / view.zoom;
  return clampView(
    { zoom, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio },
    photo,
    viewport,
    padding,
  );
}
