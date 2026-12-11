// How many slides the editing canvas can hold. The editor draws every slide on
// one canvas; iOS and iPadOS show a blank canvas once it passes this area.
import { RATIOS } from "../constants/editor.js";

export const ABSOLUTE_MAX_SLIDES = 10;
export const MIN_SLIDES = 2;
export const IOS_MAX_CANVAS_PIXELS = 16777216;

export function isAppleTouchDevice(nav = typeof navigator !== "undefined" ? navigator : null) {
  if (!nav) return false;
  if (/iPad|iPhone|iPod/.test(nav.userAgent || "")) return true;
  // iPadOS reports itself as a Mac but has a touch screen.
  return /Mac/.test(nav.platform || "") && nav.maxTouchPoints > 1;
}

export function canvasPixelLimit(nav) {
  return isAppleTouchDevice(nav) ? IOS_MAX_CANVAS_PIXELS : Infinity;
}

export function maxSlidesFor(ratioKey, pixelLimit = canvasPixelLimit()) {
  const ratio = RATIOS[ratioKey];
  if (!ratio) return ABSOLUTE_MAX_SLIDES;
  const fits = Math.floor(pixelLimit / (ratio.w * ratio.h));
  return Math.max(MIN_SLIDES, Math.min(ABSOLUTE_MAX_SLIDES, fits));
}
