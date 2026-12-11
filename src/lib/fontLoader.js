import { availableWeight, fontQuery } from "./webFonts.js";

// Each import adds one weight's @font-face rules (split by character range)
// to the page. Nothing is fetched until a text uses the font, and then only
// the slices holding its characters. Paths must be literal for Vite.
const STYLESHEETS = {
  "noto-sans-tc": {
    400: () => import("@fontsource/noto-sans-tc/400.css"),
    700: () => import("@fontsource/noto-sans-tc/700.css"),
  },
  "noto-serif-tc": {
    400: () => import("@fontsource/noto-serif-tc/400.css"),
    700: () => import("@fontsource/noto-serif-tc/700.css"),
  },
  "lxgw-wenkai-tc": {
    400: () => import("@fontsource/lxgw-wenkai-tc/400.css"),
    700: () => import("@fontsource/lxgw-wenkai-tc/700.css"),
  },
  huninn: {
    400: () => import("@fontsource/huninn/400.css"),
  },
  "bebas-neue": {
    400: () => import("@fontsource/bebas-neue/400.css"),
  },
  "playfair-display": {
    400: () => import("@fontsource/playfair-display/400.css"),
    700: () => import("@fontsource/playfair-display/700.css"),
  },
  montserrat: {
    400: () => import("@fontsource/montserrat/400.css"),
    700: () => import("@fontsource/montserrat/700.css"),
  },
  caveat: {
    400: () => import("@fontsource/caveat/400.css"),
    700: () => import("@fontsource/caveat/700.css"),
  },
};

const stylesheets = new Map();

function loadStylesheet(font, weight) {
  const shipped = availableWeight(font, weight);
  const key = `${font.id}/${shipped}`;
  if (!stylesheets.has(key)) {
    const load = STYLESHEETS[font.id]?.[shipped];
    const pending = load
      ? load()
      : Promise.reject(new Error(`No stylesheet for ${key}`));
    // A failed import (offline) may be retried later.
    stylesheets.set(key, pending.catch((error) => {
      stylesheets.delete(key);
      throw error;
    }));
  }
  return stylesheets.get(key);
}

// Makes sure every character of a request can be drawn in its font.
// Resolves to true when something had to be downloaded (texts must then be
// measured again), false when it was already there; rejects when it cannot
// be fetched.
export async function loadFontRequest(request) {
  if (typeof document === "undefined" || !document.fonts) return false;
  await loadStylesheet(request.font, request.weight);
  const query = fontQuery(request);
  if (document.fonts.check(query, request.text)) return false;
  await document.fonts.load(query, request.text);
  if (!document.fonts.check(query, request.text)) {
    throw new Error(`${request.font.family} did not load`);
  }
  return true;
}

// For export: waits for every request, up to a time limit. Returns the fonts
// that are still missing (empty when all is ready) and whether anything new
// arrived.
export async function waitForFontRequests(requests, timeoutMs = 15000) {
  let changed = false;
  const missing = new Set();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  const settled = Promise.all(
    requests.map((request) =>
      loadFontRequest(request).then(
        (loaded) => {
          changed = changed || loaded;
        },
        () => missing.add(request.font),
      ),
    ),
  );
  const outcome = await Promise.race([settled, timeout]);
  clearTimeout(timer);
  if (outcome === "timeout") {
    for (const request of requests) {
      if (!document.fonts.check(fontQuery(request), request.text)) missing.add(request.font);
    }
  }
  return { missing: [...missing], changed };
}
