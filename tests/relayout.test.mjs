import assert from "node:assert/strict";
import { test } from "node:test";
import { carryManagedText, carrySlotPhotos, isCustomSlot, itemsBeyond, scaleItemsY } from "../src/lib/relayout.js";
import { buildTemplateLayout } from "../src/lib/templateLayout.js";
import { RATIOS, TEMPLATES } from "../src/constants/editor.js";

const withPhoto = (slot, name) => ({ ...slot, imageSrc: `src-${name}`, imageName: name });

test("placed photos move to the new frames in order", () => {
  const previous = [withPhoto({ id: "a" }, "one"), { id: "b" }, withPhoto({ id: "c" }, "two")];
  const next = carrySlotPhotos(previous, [{ id: "x" }, { id: "y" }, { id: "z" }]);
  assert.deepEqual(next.map((slot) => slot.imageName), ["one", "two", undefined]);
});

test("extra photos are left out and empty layouts stay untouched", () => {
  const previous = [withPhoto({ id: "a" }, "one"), withPhoto({ id: "b" }, "two")];
  assert.deepEqual(carrySlotPhotos(previous, [{ id: "x" }]).map((slot) => slot.imageName), ["one"]);
  const next = [{ id: "x" }];
  assert.equal(carrySlotPhotos([{ id: "a" }], next), next);
});

test("both halves of a swap pair receive the same photo", () => {
  const previous = [withPhoto({ id: "a" }, "one"), withPhoto({ id: "b" }, "two")];
  const { slots } = buildTemplateLayout("swap-square", 1080, 1350, 2);
  const next = carrySlotPhotos(previous, slots);
  const first = next.filter((slot) => slot.swapGroup === "swap-1");
  assert.deepEqual(new Set(first.filter((slot) => slot.swapSource === "a").map((slot) => slot.imageName)), new Set(["one"]));
  assert.deepEqual(new Set(first.filter((slot) => slot.swapSource === "b").map((slot) => slot.imageName)), new Set(["two"]));
  assert.ok(next.filter((slot) => slot.swapGroup === "swap-2").every((slot) => !slot.imageSrc));
});

test("photos in a swap layout carry out as one photo per pair half", () => {
  const { slots } = buildTemplateLayout("swap-square", 1080, 1350, 2);
  const filled = slots.map((slot) => (slot.swapGroup === "swap-1" ? withPhoto(slot, slot.swapSource) : slot));
  const next = carrySlotPhotos(filled, [{ id: "x" }, { id: "y" }, { id: "z" }]);
  assert.deepEqual(next.map((slot) => slot.imageName), ["a", "b", undefined]);
});

test("every template keeps its photos through a ratio and slide-count change", () => {
  for (const { id } of TEMPLATES.filter((template) => template.id !== "blank")) {
    const before = buildTemplateLayout(id, 1080, RATIOS["4:5"].h, 3).slots;
    if (!before.length) continue;
    const filled = carrySlotPhotos([withPhoto({ id: "seed" }, "kept")], before);
    const after = carrySlotPhotos(filled, buildTemplateLayout(id, 1080, RATIOS["9:16"].h, 4).slots);
    assert.ok(after.some((slot) => slot.imageName === "kept"), id);
    assert.ok(after.every((slot) => slot.width > 0 && slot.height > 0), id);
  }
});

test("edited template text survives a rebuild, positions come from the new layout", () => {
  const previous = [
    { id: "p1", type: "text", text: "我的標題", fill: "#ff0000", x: 1, y: 1 },
    { id: "s", type: "sticker" },
    { id: "p2", type: "text", text: "副標", x: 2, y: 2 },
  ];
  const next = carryManagedText(previous, [
    { id: "n1", type: "text", text: "預設標題", fill: "#111111", x: 10, y: 20 },
    { id: "n2", type: "text", text: "預設副標", x: 30, y: 40 },
    { id: "n3", type: "text", text: "新增的" },
  ]);
  assert.deepEqual(next.map((item) => item.text), ["我的標題", "副標", "新增的"]);
  assert.deepEqual([next[0].id, next[0].x, next[0].y, next[0].fill], ["n1", 10, 20, "#ff0000"]);
});

test("free objects keep their relative height and stay on the canvas", () => {
  const items = [{ id: "a", y: 675, height: 100 }, { id: "b", y: 1300, height: 800 }, { id: "t", y: 1000 }];
  const scaled = scaleItemsY(items, 1350, 608);
  assert.equal(scaled[0].y, 304);
  assert.deepEqual([scaled[1].y, scaled[1].height], [0, 608]);
  assert.ok(scaled[2].y <= 608 && !("height" in scaled[2]));
  assert.equal(scaleItemsY(items, 1350, 1350), items);
});

test("objects past the last slide are found; custom frames are recognised", () => {
  const items = [{ id: "a", x: 0 }, { id: "b", x: 2159 }, { id: "c", x: 2160 }, { id: "d", x: 5000 }];
  assert.deepEqual(itemsBeyond(items, 2160).map((item) => item.id), ["c", "d"]);
  assert.equal(isCustomSlot({ label: "自訂圖框" }), true);
  assert.equal(isCustomSlot({ label: "封面照片" }), false);
});
