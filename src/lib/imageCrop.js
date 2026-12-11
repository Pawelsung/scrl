const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * The part of a source image to draw so it fills a box of the given aspect
 * ratio without stretching. `zoom` (>= 1) tightens the crop; `panX` / `panY`
 * (-1..1) slide it between the edges of what is left over.
 * Returns a rectangle in source pixels.
 */
export function getCoverCrop(sourceW, sourceH, aspect, zoom = 1, panX = 0, panY = 0) {
  if (!(sourceW > 0 && sourceH > 0 && aspect > 0)) return null;
  let width = sourceW;
  let height = sourceW / aspect;
  if (height > sourceH) {
    height = sourceH;
    width = sourceH * aspect;
  }
  const safeZoom = clamp(zoom || 1, 1, 8);
  width /= safeZoom;
  height /= safeZoom;
  const x = ((sourceW - width) / 2) * (1 + clamp(panX || 0, -1, 1));
  const y = ((sourceH - height) / 2) * (1 + clamp(panY || 0, -1, 1));
  return { x, y, width, height };
}
