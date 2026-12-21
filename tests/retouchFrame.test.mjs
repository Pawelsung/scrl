import test from "node:test";
import assert from "node:assert/strict";
import { FRAME_STYLES, NEUTRAL_FRAME, chooseFrameStyle, frameInsets, framedLayout, isNeutralFrame, normalizeFrame } from "../src/retouch/frame.js";

test("normalizeFrame", () => {
  assert.deepEqual(normalizeFrame(null), { style: "none", size: 30, color: "#ffffff" });
  assert.deepEqual(normalizeFrame(NEUTRAL_FRAME), { ...NEUTRAL_FRAME });
  assert.deepEqual(normalizeFrame({ style: "black", size: 250.4, color: "nope" }), { style: "black", size: 100, color: "#000000" });
  assert.deepEqual(normalizeFrame({ style: "gold", size: -3, color: "#AABBCC" }), { style: "none", size: 1, color: "#aabbcc" });
  assert.equal(isNeutralFrame({ style: "none", size: 90, color: "#000000" }), true);
  assert.equal(isNeutralFrame({ style: "polaroid" }), false);
});

test("the styles asked for are all there", () => {
  assert.deepEqual(FRAME_STYLES.map((entry) => entry.id), ["none", "white", "black", "polaroid", "rounded"]);
});

test("choosing a style takes its colour and keeps the width", () => {
  assert.deepEqual(chooseFrameStyle({ style: "white", size: 55, color: "#ff0000" }, "black"), { style: "black", size: 55, color: "#000000" });
  assert.deepEqual(chooseFrameStyle({ style: "black", size: 55, color: "#000000" }, "rounded"), { style: "rounded", size: 55, color: "#ffffff" });
  assert.equal(chooseFrameStyle({ style: "black" }, "none").style, "none");
});

test("frameInsets follows the picture's shorter side", () => {
  const none = frameInsets({ style: "none", size: 100 }, { width: 1000, height: 800 });
  assert.deepEqual(none, { left: 0, top: 0, right: 0, bottom: 0, radius: 0 });
  assert.deepEqual(frameInsets({ style: "white", size: 1 }, { width: 1000, height: 800 }), { left: 8, top: 8, right: 8, bottom: 8, radius: 0 });
  assert.deepEqual(frameInsets({ style: "black", size: 100 }, { width: 800, height: 1000 }), { left: 120, top: 120, right: 120, bottom: 120, radius: 0 });
  assert.deepEqual(frameInsets({ style: "polaroid", size: 100 }, { width: 800, height: 1000 }), { left: 120, top: 120, right: 120, bottom: 480, radius: 0 });
  assert.deepEqual(frameInsets({ style: "rounded", size: 100 }, { width: 800, height: 1000 }), { left: 120, top: 120, right: 120, bottom: 120, radius: 48 });
  // A tiny picture still gets a border.
  assert.equal(frameInsets({ style: "white", size: 1 }, { width: 20, height: 20 }).left, 1);
});

test("the border is the same share of the picture on the preview and the export", () => {
  const frame = { style: "polaroid", size: 42 };
  const small = frameInsets(frame, { width: 1200, height: 800 });
  const large = frameInsets(frame, { width: 3600, height: 2400 });
  assert.ok(Math.abs(large.left - small.left * 3) <= 2);
  assert.ok(Math.abs(large.bottom - small.bottom * 3) <= 6);
});

test("framedLayout adds the border outside the picture", () => {
  const plain = framedLayout({ style: "none" }, { width: 1000, height: 800 });
  assert.deepEqual(plain, { scale: 1, content: { width: 1000, height: 800 }, insets: { left: 0, top: 0, right: 0, bottom: 0, radius: 0 }, width: 1000, height: 800 });
  const framed = framedLayout({ style: "polaroid", size: 100 }, { width: 800, height: 1000 });
  assert.equal(framed.scale, 1);
  assert.deepEqual(framed.content, { width: 800, height: 1000 });
  assert.equal(framed.width, 800 + 240);
  assert.equal(framed.height, 1000 + 120 + 480);
});

test("framedLayout shrinks everything when the whole would be too large", () => {
  const limit = 16777216;
  const content = { width: 4096, height: 4096 };
  assert.equal(framedLayout({ style: "none" }, content, limit).scale, 1);
  for (const style of ["white", "polaroid", "rounded"]) {
    for (const size of [1, 30, 100]) {
      const layout = framedLayout({ style, size }, content, limit);
      assert.ok(layout.width * layout.height <= limit, `${style} ${size}`);
      assert.ok(layout.scale < 1);
      // It uses nearly all the room it is allowed.
      assert.ok(layout.width * layout.height > limit * 0.98, `${style} ${size}`);
      assert.equal(layout.width, layout.content.width + layout.insets.left + layout.insets.right);
      assert.equal(layout.height, layout.content.height + layout.insets.top + layout.insets.bottom);
      assert.ok(Math.abs(layout.content.width / layout.content.height - 1) < 0.001);
    }
  }
});
