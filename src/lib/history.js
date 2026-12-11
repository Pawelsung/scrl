// Undo/redo bookkeeping, kept free of React so it can be tested directly.
// A history is { past, future }: snapshots to return to, oldest first, and
// snapshots that were undone, nearest first.

export const HISTORY_LIMIT = 50;
// Edits of the same kind closer together than this count as one step.
export const COALESCE_WINDOW_MS = 800;

export const emptyHistory = Object.freeze({ past: Object.freeze([]), future: Object.freeze([]) });

// Remembers `snapshot` (the state just before a change) and drops the redo branch.
export function recordHistory(history, snapshot) {
  return { past: [...history.past.slice(-(HISTORY_LIMIT - 1)), snapshot], future: [] };
}

// Both steps take the current state so it can be restored by the opposite step.
// They return null when there is nothing to move to.
export function stepBack(history, current) {
  if (!history.past.length) return null;
  return {
    snapshot: history.past[history.past.length - 1],
    history: { past: history.past.slice(0, -1), future: [current, ...history.future].slice(0, HISTORY_LIMIT) },
  };
}

export function stepForward(history, current) {
  if (!history.future.length) return null;
  return {
    snapshot: history.future[0],
    history: { past: [...history.past.slice(-(HISTORY_LIMIT - 1)), current], future: history.future.slice(1) },
  };
}

// Decides whether an edit starts a new undo step. Edits that share a key and
// keep arriving within the window (a slider drag, a held arrow key, typing)
// collapse into the step recorded for the first of them. A different key, a
// pause, or reset() starts a new step. Edits without a key always record.
export function createCoalescer(windowMs = COALESCE_WINDOW_MS, now = Date.now) {
  let lastKey = null;
  let lastAt = 0;
  return {
    shouldRecord(key) {
      const at = now();
      const continues = key != null && key === lastKey && at - lastAt < windowMs;
      lastKey = key ?? null;
      lastAt = at;
      return !continues;
    },
    reset() {
      lastKey = null;
    },
  };
}

// The keys whose values differ between two flat objects, as a stable string.
export function changedKeys(previous, next) {
  const keys = new Set([...Object.keys(previous || {}), ...Object.keys(next || {})]);
  return [...keys].filter((key) => previous?.[key] !== next?.[key]).sort().join(",");
}
