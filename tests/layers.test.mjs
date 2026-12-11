import assert from "node:assert/strict";
import { test } from "node:test";
import { describeLayers, isSelectable, moveLayer, moveLayerOnto } from "../src/lib/layers.js";

const order = [
  { kind: "slot", id: "s1" },
  { kind: "element", id: "a" },
  { kind: "element", id: "b" },
  { kind: "element", id: "c" },
];
const ids = (list) => list.map((entry) => entry.id).join("");

test("a layer moves one step, or to either end", () => {
  assert.equal(ids(moveLayer(order, "element", "a", "up")), "s1bac");
  assert.equal(ids(moveLayer(order, "element", "a", "down")), "as1bc");
  assert.equal(ids(moveLayer(order, "element", "a", "front")), "s1bca");
  assert.equal(ids(moveLayer(order, "element", "c", "back")), "cs1ab");
});

test("a move that changes nothing returns the same array", () => {
  assert.equal(moveLayer(order, "element", "c", "up"), order);
  assert.equal(moveLayer(order, "slot", "s1", "down"), order);
  assert.equal(moveLayer(order, "element", "c", "front"), order);
  assert.equal(moveLayer(order, "element", "missing", "up"), order);
  assert.equal(moveLayer(order, "element", "a", 9), order);
  // An element and a slot may share an id; the kind tells them apart.
  assert.equal(moveLayer(order, "slot", "a", "up"), order);
});

test("moving does not change the original order", () => {
  moveLayer(order, "element", "a", "front");
  assert.equal(ids(order), "s1abc");
});

test("a dragged layer takes the place of the one it is dropped on", () => {
  assert.equal(ids(moveLayerOnto(order, "element", "c", "slot", "s1")), "cs1ab");
  assert.equal(ids(moveLayerOnto(order, "slot", "s1", "element", "b")), "abs1c");
  assert.equal(moveLayerOnto(order, "element", "a", "element", "missing"), order);
});

test("rows are listed top first with a label, page and flags", () => {
  const elements = [
    { id: "a", type: "image", x: 100, y: 0, width: 200, src: "data:a" },
    { id: "b", type: "text", x: 1200, y: 0, width: 300, text: "  夏季\n新品  上市 ", hidden: true },
    { id: "c", type: "sticker", x: 5000, y: 0, width: 100, fill: "#ffea73", locked: true },
    { id: "old", type: "frameRect", x: 0, y: 0, width: 10 },
  ];
  const slots = [{ id: "s1", x: 0, y: 0, width: 1080, imageSrc: "data:s" }];
  const rows = describeLayers([...order, { kind: "element", id: "old" }], elements, slots, { singleW: 1080, slides: 3 });
  assert.deepEqual(rows.map((row) => row.id), ["c", "b", "a", "s1"]);
  assert.deepEqual(rows.map((row) => row.label), ["貼紙", "文字", "照片", "圖框"]);
  assert.deepEqual(rows.map((row) => row.page), [3, 2, 1, 1]);
  assert.equal(rows[1].detail, "夏季 新品 上市");
  assert.equal(rows[1].hidden, true);
  assert.equal(rows[0].locked, true);
  assert.equal(rows[0].fill, "#ffea73");
  assert.equal(rows[2].thumbSrc, "data:a");
  assert.equal(rows[3].thumbSrc, "data:s");
});

test("long text is shortened and missing objects are skipped", () => {
  const rows = describeLayers(
    [{ kind: "element", id: "t" }, { kind: "element", id: "gone" }],
    [{ id: "t", type: "text", x: 0, y: 0, width: 10, text: "字".repeat(40) }],
    [],
    { singleW: 1080, slides: 2 }
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].detail, `${"字".repeat(24)}…`);
});

test("hidden and locked objects are not selectable", () => {
  assert.equal(isSelectable({ id: "a" }), true);
  assert.equal(isSelectable({ id: "a", hidden: true }), false);
  assert.equal(isSelectable({ id: "a", locked: true }), false);
  assert.equal(isSelectable(null), false);
});
