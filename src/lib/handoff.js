// Carries photos from the retouch tab to the slicer. Memory only: the photos
// never leave the page, and a reload simply drops whatever was not collected.

let pending = [];
const listeners = new Set();

// Queues a photo and tells whoever is listening that there is something to take.
export function offerImage(blob, name = "retouch.jpg") {
  if (!blob) return;
  pending.push({ blob, name });
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error("Handoff listener failed:", err);
    }
  }
}

// Returns everything queued so far and empties the queue, so no photo is added twice.
export function takePendingImages() {
  const taken = pending;
  pending = [];
  return taken;
}

export function subscribeHandoff(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
