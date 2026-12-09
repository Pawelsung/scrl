import { useSyncExternalStore } from "react";

// Whether an object on the canvas is being dragged, resized or pinched.
// Kept outside React state so that toggling it re-renders only the photo
// nodes that subscribe, not the whole editor.
let interacting = false;
const listeners = new Set();

export function setCanvasInteracting(value) {
  const next = Boolean(value);
  if (next === interacting) return;
  interacting = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => interacting;
const getServerSnapshot = () => false;

export function useCanvasInteracting() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
