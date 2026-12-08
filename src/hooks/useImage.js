import { useEffect, useState } from "react";
import { useCanvasInteracting } from "../lib/canvasInteraction.js";

// Photos larger than this get a smaller stand-in that is drawn while an
// object is being moved, so each frame samples far fewer pixels.
const PROXY_MIN_SOURCE = 1400;
const PROXY_MAX_DIMENSION = 1024;
const proxyCache = new Map();

function buildProxy(img) {
  const longest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
  if (!longest || longest < PROXY_MIN_SOURCE) return null;
  const ratio = PROXY_MAX_DIMENSION / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * ratio));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * ratio));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function getProxy(src, img) {
  if (proxyCache.has(src)) return proxyCache.get(src);
  let proxy = null;
  try {
    proxy = buildProxy(img);
  } catch {
    proxy = null;
  }
  proxyCache.set(src, proxy);
  // Keep the cache from growing without bound across long sessions.
  if (proxyCache.size > 40) proxyCache.delete(proxyCache.keys().next().value);
  return proxy;
}

export function useImage(src) {
  const [image, setImage] = useState(null);

  useEffect(() => {
    if (!src) {
      setImage(null);
      return;
    }

    let active = true;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (active) setImage(img);
    };
    img.src = src;

    return () => {
      active = false;
    };
  }, [src]);

  return image;
}

/**
 * Returns the full image (for measuring and for export) plus the image to
 * actually paint: a lighter stand-in while something is being moved on the
 * canvas, the original otherwise. Pass `allowProxy = false` when exporting.
 */
export function useCanvasImage(src, allowProxy = true) {
  const image = useImage(src);
  const interacting = useCanvasInteracting();
  const [proxy, setProxy] = useState(null);

  useEffect(() => {
    if (!image || !src) {
      setProxy(null);
      return undefined;
    }
    if (proxyCache.has(src)) {
      setProxy(proxyCache.get(src));
      return undefined;
    }
    let active = true;
    const run = () => {
      if (active) setProxy(getProxy(src, image));
    };
    const useIdle = typeof window.requestIdleCallback === "function";
    const handle = useIdle ? window.requestIdleCallback(run, { timeout: 800 }) : window.setTimeout(run, 60);
    return () => {
      active = false;
      if (useIdle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [image, src]);

  const paint = allowProxy && interacting && proxy ? proxy : image;
  return { image, paint, interacting: allowProxy && interacting };
}
