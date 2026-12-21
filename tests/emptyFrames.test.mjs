import assert from "node:assert/strict";
import { test } from "node:test";
import { getSelectedTypeLabel, getSlotLabel, listEmptyFrameTargets } from "../src/lib/editorUtils.js";

const W = 1080;
const slot = (id, x, y, extra = {}) => ({ id, x, y, width: 400, height: 400, imageSrc: null, ...extra });
const ids = (targets) => targets.map((target) => target.slotIds.join("+"));
const view = { singleW: W, slides: 3, firstSlide: 0 };

test("new photos go to the empty frames of the slides in view, in the order the frames were made", () => {
  const slots = [
    slot("a", 600, 100),
    slot("b", 50, 100),
    slot("filled", 50, 900, { imageSrc: "data:x" }),
    slot("hidden", 500, 900, { hidden: true }),
    slot("locked", 500, 950, { locked: true }),
    slot("c", W + 50, 100),
    slot("d", 50, 600),
  ];
  assert.deepEqual(ids(listEmptyFrameTargets(slots, view)), ["a", "b", "d"]);
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, firstSlide: 1 })), ["c"]);
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, firstSlide: 2 })), []);
  // Every slide on screen counts.
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, lastSlide: 2 })), ["a", "b", "c", "d"]);
});

test("a selected empty frame is filled first, and its slide counts as in view", () => {
  const slots = [slot("a", 50, 100), slot("b", 600, 100), slot("c", W + 50, 100), slot("d", W + 600, 100)];
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, selectedSlotId: "b" })), ["b", "a"]);
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, selectedSlotId: "d" })), ["d", "a", "b", "c"]);
  // A selected frame that already has a photo changes nothing.
  const filled = slots.map((s) => (s.id === "b" ? { ...s, imageSrc: "data:x" } : s));
  assert.deepEqual(ids(listEmptyFrameTargets(filled, { ...view, selectedSlotId: "b" })), ["a"]);
});

test("a frame lying across two slides is in view on either of them", () => {
  // The four-frame collage: each frame spans the seam between slides 1 and 2.
  const wide = (id, x, extra = {}) => slot(id, x, 100, { width: 900, ...extra });
  const slots = [wide("across", W - 600), slot("first", 50, 600), slot("second", W + 600, 600), slot("third", 2 * W + 50, 100)];
  // Its middle is on slide 1, and it still shows on slide 2.
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, firstSlide: 0 })), ["across", "first"]);
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, firstSlide: 1 })), ["across", "second"]);
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, firstSlide: 2 })), ["third"]);
  // Every slide in view: each frame once, in the order the frames were made.
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, lastSlide: 2 })), ["across", "first", "second", "third"]);
  // A frame that only touches the next slide's edge is not on it.
  const edge = [slot("edge", W - 400, 100), slot("next", W, 100)];
  assert.deepEqual(ids(listEmptyFrameTargets(edge, { ...view, firstSlide: 1 })), ["next"]);
  assert.deepEqual(ids(listEmptyFrameTargets(edge, { ...view, firstSlide: 0 })), ["edge"]);
  // Frames reaching past either end of the canvas stay on the end slides.
  const ends = [slot("before", -300, 100), slot("after", 3 * W - 100, 100)];
  assert.deepEqual(ids(listEmptyFrameTargets(ends, { ...view, firstSlide: 0 })), ["before"]);
  assert.deepEqual(ids(listEmptyFrameTargets(ends, { ...view, firstSlide: 2 })), ["after"]);
  // A selected frame still brings in only the slide its middle is on.
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, firstSlide: 2, selectedSlotId: "across" })), ["across", "first", "third"]);
});

test("the paired frames of the swap template take one photo between them", () => {
  const slots = [
    slot("top", 0, 0, { width: W, swapGroup: "g", swapSource: "a", swapLayer: "base" }),
    slot("bottom", 0, 675, { width: W, swapGroup: "g", swapSource: "b", swapLayer: "base" }),
    slot("top-square", 340, 140, { swapGroup: "g", swapSource: "b", swapLayer: "overlay" }),
    slot("bottom-square", 340, 800, { swapGroup: "g", swapSource: "a", swapLayer: "overlay" }),
  ];
  assert.deepEqual(ids(listEmptyFrameTargets(slots, view)), ["top+bottom-square", "bottom+top-square"]);
  assert.deepEqual(ids(listEmptyFrameTargets(slots, { ...view, selectedSlotId: "top-square" })), ["bottom+top-square", "top+bottom-square"]);
});

test("frames are named 圖框, including the ones saved under the old names", () => {
  assert.equal(getSelectedTypeLabel(null, { swapLayer: "base" }), "圖框");
  assert.equal(getSelectedTypeLabel(null, { swapLayer: "overlay" }), "方形圖框");
  assert.equal(getSlotLabel({}), "圖框");
  assert.equal(getSlotLabel({ label: "封面照片" }), "封面照片");
  assert.equal(getSlotLabel({ label: "第 2 張上方圖片" }), "第 2 張上方圖框");
  assert.equal(getSlotLabel({ label: "下方圖片置換區" }), "下方照片的方形圖框");
  assert.equal(getSlotLabel({ label: "IG 4:5 裁切框 複本" }), "IG 4:5 圖框 複本");
  assert.equal(getSlotLabel({ label: "跨兩張輪播裁切框" }), "跨兩張輪播圖框");
});
