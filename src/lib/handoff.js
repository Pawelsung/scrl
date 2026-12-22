// Carries photos between the two modes. Memory only: the photos never leave
// the page, and a reload simply drops whatever was not collected.
//
// Three ways a photo travels:
// - 放進切圖 (offerImage): a photo from 修圖 goes into the slicer's current slide.
// - 修這張 (requestEdit): a photo on the slicer's canvas goes to 修圖, with the
//   place it came from.
// - 套用 (returnEdit): the edited photo comes back to that place.

function createChannel(name, { keepLatest = false } = {}) {
  let pending = [];
  const listeners = new Set();
  return {
    offer(item) {
      // An edit request replaces one that was never collected: only the last
      // photo asked for is the one the person is waiting to see.
      pending = keepLatest ? [item] : [...pending, item];
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch (err) {
          console.error(`Handoff listener (${name}) failed:`, err);
        }
      }
    },
    take() {
      const taken = pending;
      pending = [];
      return taken;
    },
    size() {
      return pending.length;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const placed = createChannel("place");
const edits = createChannel("edit", { keepLatest: true });
const results = createChannel("result");

// ---- 放進切圖 ------------------------------------------------------------------

// Queues a photo and tells whoever is listening that there is something to take.
export function offerImage(blob, name = "retouch.jpg") {
  if (!blob) return;
  placed.offer({ blob, name });
}

// Returns everything queued so far and empties the queue, so no photo is added twice.
export function takePendingImages() {
  return placed.take();
}

// How many photos wait to be taken: the slicer says so while it has no work
// open to put them in.
export function pendingImageCount() {
  return placed.size();
}

export function subscribeHandoff(listener) {
  return placed.subscribe(listener);
}

// ---- 修這張 ---------------------------------------------------------------------

// target: where the photo sits in the slicer —
// { kind: "slot" | "element", id, projectId }.
export function requestEdit({ blob, name = "photo.jpg", target }) {
  if (!blob || !target?.id) return;
  edits.offer({ blob, name, target });
}

// The newest request, or null.
export function takeEditRequest() {
  return edits.take()[0] || null;
}

export function subscribeEditRequests(listener) {
  return edits.subscribe(listener);
}

// ---- 套用 -----------------------------------------------------------------------

export function returnEdit({ blob, name = "photo.jpg", target }) {
  if (!blob || !target?.id) return;
  results.offer({ blob, name, target });
}

export function takeEditResults() {
  return results.take();
}

export function subscribeEditResults(listener) {
  return results.subscribe(listener);
}

// ---- Putting an edited photo back ------------------------------------------------

// The frames that show the same photo as `slot`: a swap pair's large frame and
// the small square that mirrors it share one photo.
export function framesSharingPhoto(slots, slot) {
  if (!slot) return [];
  if (!(slot.swapGroup && slot.swapSource)) return [slot.id];
  return slots
    .filter((other) => other.swapGroup === slot.swapGroup && other.swapSource === slot.swapSource && other.imageSrc === slot.imageSrc)
    .map((other) => other.id);
}

// Where `target` points now: the frame or free photo, if it still holds a
// photo in the same work. Null when it was deleted, emptied or the work changed.
export function findEditTarget({ slots, elements, projectId }, target) {
  if (!target || target.projectId !== projectId) return null;
  if (target.kind === "slot") {
    const slot = slots.find((item) => item.id === target.id);
    return slot?.imageSrc ? { kind: "slot", item: slot } : null;
  }
  const element = elements.find((item) => item.id === target.id);
  return element?.type === "image" && element.src ? { kind: "element", item: element } : null;
}

// A free photo given a new picture: same place and width; its height follows
// the new picture's shape so it is never stretched, and its centre stays put.
// A free photo whose box crops the picture keeps its box as it is.
export function refitFreePhoto(item, aspect) {
  if (!(aspect > 0)) return item;
  if (item.cropOn) return { ...item, sourceAspect: aspect };
  const height = item.width / aspect;
  if (Math.abs(height - item.height) < 0.5) return { ...item, sourceAspect: aspect };
  const rad = ((item.rotation || 0) * Math.PI) / 180;
  // The box turns around its top-left corner: move that corner so the centre
  // of the new box lands where the centre of the old one was.
  const shift = (item.height - height) / 2;
  return {
    ...item,
    x: item.x - shift * Math.sin(rad),
    y: item.y + shift * Math.cos(rad),
    height,
    sourceAspect: aspect,
  };
}
