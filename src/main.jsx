import React from "react";
import ReactDOM from "react-dom/client";
import Root from "./Root";
import ErrorBoundary from "./components/ui/ErrorBoundary";
import "./styles.css";

const SW_CLEANUP_FLAG = "scrl_sw_cleanup_v1";

// An older build shipped a service worker. Remove it once, and only the
// registrations under this app's own path: on a shared origin (GitHub Pages)
// other projects' workers and caches must be left alone.
async function cleanupLegacyServiceWorkers() {
  if (!("serviceWorker" in navigator)) return;
  try {
    if (localStorage.getItem(SW_CLEANUP_FLAG)) return;
  } catch {
    // Storage blocked: fall through and clean up each launch.
  }

  try {
    const appScope = new URL(import.meta.env.BASE_URL, window.location.href).href;
    const regs = await navigator.serviceWorker.getRegistrations();
    const ours = regs.filter((reg) => reg.scope.startsWith(appScope));
    await Promise.all(ours.map((reg) => reg.unregister()));

    // Cache names are origin-wide, so only clear them when this app owns the
    // whole origin and really had a worker of its own.
    if (ours.length && import.meta.env.BASE_URL === "/" && "caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
    try {
      localStorage.setItem(SW_CLEANUP_FLAG, "1");
    } catch {
      // Ignore: the cleanup simply runs again next launch.
    }
  } catch (err) {
    console.warn("[SW] cleanup failed", err);
  }
}

cleanupLegacyServiceWorkers();

// iOS zooms the whole page on a pinch that touches anything but the photo or
// the canvas, and pushes the toolbars off the screen. Opened from the home
// screen there is no browser bar to bring them back. touch-action on <html>
// (styles.css) is not enough: iOS still zooms from inside an open sheet.
// Touch devices only, so a Mac's trackpad can still zoom the page.
function blockPagePinchZoom() {
  if (!navigator.maxTouchPoints) return;
  const stop = (event) => event.preventDefault();
  for (const name of ["gesturestart", "gesturechange"]) document.addEventListener(name, stop, { passive: false });
}

blockPagePinchZoom();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </React.StrictMode>
);
