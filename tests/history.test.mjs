import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HISTORY_LIMIT,
  changedKeys,
  createCoalescer,
  emptyHistory,
  recordHistory,
  stepBack,
  stepForward,
} from "../src/lib/history.js";

test("recording keeps the newest steps and clears redo", () => {
  let history = { past: ["a"], future: ["x", "y"] };
  history = recordHistory(history, "b");
  assert.deepEqual(history, { past: ["a", "b"], future: [] });

  for (let i = 0; i < HISTORY_LIMIT + 20; i += 1) history = recordHistory(history, i);
  assert.equal(history.past.length, HISTORY_LIMIT);
  assert.equal(history.past.at(-1), HISTORY_LIMIT + 19);
});

test("undo then redo returns to the same state and history", () => {
  const start = recordHistory(recordHistory(emptyHistory, "s0"), "s1");
  const back = stepBack(start, "s2");
  assert.equal(back.snapshot, "s1");
  assert.deepEqual(back.history, { past: ["s0"], future: ["s2"] });

  const forward = stepForward(back.history, back.snapshot);
  assert.equal(forward.snapshot, "s2");
  assert.deepEqual(forward.history, start);
});

test("stepping walks the whole history in order without duplicates", () => {
  let history = emptyHistory;
  for (const snapshot of ["s0", "s1", "s2"]) history = recordHistory(history, snapshot);
  let current = "s3";
  const seen = [];
  for (let step = stepBack(history, current); step; step = stepBack(history, current)) {
    ({ history, snapshot: current } = step);
    seen.push(current);
  }
  assert.deepEqual(seen, ["s2", "s1", "s0"]);
  assert.deepEqual(history.future, ["s1", "s2", "s3"]);
  for (let step = stepForward(history, current); step; step = stepForward(history, current)) {
    ({ history, snapshot: current } = step);
  }
  assert.equal(current, "s3");
  assert.deepEqual(history, { past: ["s0", "s1", "s2"], future: [] });
});

test("nothing to step to returns null and the input is not mutated", () => {
  assert.equal(stepBack(emptyHistory, "now"), null);
  assert.equal(stepForward(emptyHistory, "now"), null);
  const history = { past: ["a"], future: [] };
  stepBack(history, "now");
  recordHistory(history, "b");
  assert.deepEqual(history, { past: ["a"], future: [] });
});

test("a run of the same edit is one step until it pauses", () => {
  let time = 0;
  const coalescer = createCoalescer(800, () => time);
  assert.equal(coalescer.shouldRecord("nudge:a"), true);
  // A held key keeps arriving inside the window, however long the run lasts.
  for (let i = 0; i < 60; i += 1) {
    time += 100;
    assert.equal(coalescer.shouldRecord("nudge:a"), false);
  }
  time += 800;
  assert.equal(coalescer.shouldRecord("nudge:a"), true);
});

test("a different edit, an unkeyed edit or a reset starts a new step", () => {
  let time = 0;
  const coalescer = createCoalescer(800, () => time);
  assert.equal(coalescer.shouldRecord("edit:a:fill"), true);
  assert.equal(coalescer.shouldRecord("edit:a:opacity"), true);
  assert.equal(coalescer.shouldRecord("edit:b:opacity"), true);
  assert.equal(coalescer.shouldRecord(null), true);
  assert.equal(coalescer.shouldRecord(null), true);
  assert.equal(coalescer.shouldRecord("edit:b:opacity"), true);
  assert.equal(coalescer.shouldRecord("edit:b:opacity"), false);
  // After an undo the next edit of the same kind must be undoable on its own.
  coalescer.reset();
  assert.equal(coalescer.shouldRecord("edit:b:opacity"), true);
});

test("changedKeys lists differing fields in a stable order", () => {
  assert.equal(changedKeys({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 }), "b,c");
  assert.equal(changedKeys({ a: 1 }, { a: 1 }), "");
  assert.equal(changedKeys(undefined, { z: 1, a: 2 }), "a,z");
});
