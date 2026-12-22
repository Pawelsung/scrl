import test from "node:test";
import assert from "node:assert/strict";
import { DRAFT_LOAD_FAILED, DRAFT_PENDING, DRAFT_SAVED, DRAFT_SAVE_FAILED, draftStatusText, saveStillFailing } from "../src/lib/draftStatus.js";

test("a work that cannot be read is not called a failed save", () => {
  assert.equal(draftStatusText(DRAFT_LOAD_FAILED), "讀不到上次的作品");
  assert.ok(!draftStatusText(DRAFT_LOAD_FAILED).includes("儲存"));
  assert.ok(draftStatusText(DRAFT_SAVE_FAILED).includes("儲存失敗"));
  assert.equal(draftStatusText(""), "");
  assert.equal(draftStatusText("nope"), "");
});

test("a save that keeps failing is one failure, until a save works", () => {
  // What the top bar sees while autosave fails after every change.
  const states = ["", DRAFT_PENDING, DRAFT_SAVE_FAILED, DRAFT_PENDING, DRAFT_SAVE_FAILED, DRAFT_PENDING, DRAFT_SAVED, DRAFT_PENDING, DRAFT_SAVE_FAILED];
  const seen = [];
  let failing = false;
  for (const state of states) {
    failing = saveStillFailing(failing, state);
    seen.push(failing);
  }
  assert.deepEqual(seen, [false, false, true, true, true, true, false, false, true]);
  // The alert is there exactly while this is true, so it is spoken when it turns true: twice here.
  assert.equal(seen.filter((now, index) => now && !seen[index - 1]).length, 2);
});

test("another work on the canvas, or one that cannot be read, ends a failing save", () => {
  assert.equal(saveStillFailing(true, ""), false);
  assert.equal(saveStillFailing(true, DRAFT_LOAD_FAILED), false);
  assert.equal(saveStillFailing(false, DRAFT_LOAD_FAILED), false);
  assert.equal(saveStillFailing(false, DRAFT_PENDING), false);
});
