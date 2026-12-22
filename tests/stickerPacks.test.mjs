import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeProject } from "../src/lib/projectSchema.js";
import { describeLayers } from "../src/lib/layers.js";
import {
  STICKER_PACKS,
  findPackSticker,
  isValidPackId,
  isValidStickerId,
  loadStickerPack,
  waitForStickerPacks,
} from "../src/stickers/index.js";

const base = (elements) => ({ slides: 3, ratioKey: "4:5", elements });
const pack = (extra) => ({
  id: "p1",
  type: "sticker",
  stickerType: "pack",
  packId: "arrows",
  stickerId: "placeholder",
  fill: "#ffffff",
  x: 10,
  y: 20,
  width: 180,
  height: 120,
  ...extra,
});

test("the four packs are registered in order", () => {
  assert.deepEqual(
    STICKER_PACKS.map((entry) => [entry.id, entry.name]),
    [["arrows", "箭頭"], ["bubbles", "對話框"], ["marks", "手繪標記"], ["labels", "標籤印章"]]
  );
});

test("pack and sticker ids are lowercase letters, digits and hyphens, up to 40", () => {
  for (const check of [isValidPackId, isValidStickerId]) {
    assert.equal(check("curve-right"), true);
    assert.equal(check("a"), true);
    assert.equal(check("a".repeat(40)), true);
    assert.equal(check("a".repeat(41)), false);
    for (const bad of ["", "Arrows", "a b", "a_b", "../x", "a/b", "箭頭", null, undefined, 5, {}]) {
      assert.equal(check(bad), false, String(bad));
    }
  }
});

test("a well-formed pack sticker survives, even when the pack or sticker is unknown", () => {
  const out = sanitizeProject(
    base([pack(), pack({ id: "p2", packId: "future-pack", stickerId: "never-drawn" }), pack({ id: "p3", stickerId: "gone-after-edit" })])
  );
  assert.deepEqual(out.elements.map((item) => item.id), ["p1", "p2", "p3"]);
  assert.equal(out.elements[0].packId, "arrows");
  assert.equal(out.elements[0].fill, "#ffffff");
});

test("a pack sticker with a malformed id is dropped", () => {
  const out = sanitizeProject(
    base([
      pack({ id: "a", packId: "Arrows" }),
      pack({ id: "b", stickerId: "has space" }),
      pack({ id: "c", packId: undefined }),
      pack({ id: "d", stickerId: 7 }),
      pack({ id: "e", stickerId: "x".repeat(41) }),
      pack({ id: "ok" }),
    ])
  );
  assert.deepEqual(out.elements.map((item) => item.id), ["ok"]);
});

test("the seven built-in stickers are untouched", () => {
  const types = ["tape", "star", "circle", "heart", "diamond", "triangle", "spark"];
  const out = sanitizeProject(
    base([
      ...types.map((stickerType, index) => ({ id: `s${index}`, type: "sticker", stickerType, x: 0, y: 0, width: 50, height: 50 })),
      { id: "bad", type: "sticker", stickerType: "unknown", x: 0, y: 0, width: 50, height: 50 },
    ])
  );
  assert.deepEqual(out.elements.map((item) => item.stickerType), types);
});

test("a pack sticker is named after its artwork once the pack is known", () => {
  const elements = [pack()];
  const order = [{ kind: "element", id: "p1" }];
  const ctx = { singleW: 1080, slides: 3 };
  assert.equal(describeLayers(order, elements, [], ctx)[0].label, "貼紙");
  assert.equal(describeLayers(order, elements, [], { ...ctx, stickerName: () => null })[0].label, "貼紙");
  assert.equal(describeLayers(order, elements, [], { ...ctx, stickerName: () => "彎箭頭" })[0].label, "彎箭頭");
  assert.equal(describeLayers(order, elements, [], ctx)[0].fill, "#ffffff");
});

test("loading is cached, an unknown pack is rejected, and waiting reports what is missing", async () => {
  const first = await loadStickerPack("arrows");
  assert.equal(await loadStickerPack("arrows"), first);
  await assert.rejects(loadStickerPack("no-such-pack"));
  assert.deepEqual(await waitForStickerPacks(["arrows", "arrows"]), []);
  assert.deepEqual(await waitForStickerPacks(["arrows", "no-such-pack"]), ["no-such-pack"]);
  assert.equal(findPackSticker(first, "no-such-sticker"), null);
  assert.equal(findPackSticker(undefined, "x"), null);
});

for (const entry of STICKER_PACKS) {
  test(`pack file "${entry.id}" follows the format`, async () => {
    const { default: file } = await entry.load();
    assert.equal(file.id, entry.id, "the id matches the registry and the file name");
    assert.equal(isValidPackId(file.id), true);
    assert.equal(typeof file.name, "string");
    assert.ok(file.name.length > 0);
    assert.ok(Array.isArray(file.stickers) && file.stickers.length > 0, "has stickers");

    const seen = new Set();
    const names = new Set();
    for (const sticker of file.stickers) {
      const label = `${entry.id}/${sticker.id}`;
      assert.equal(isValidStickerId(sticker.id), true, `${label}: id`);
      assert.equal(seen.has(sticker.id), false, `${label}: duplicate id`);
      seen.add(sticker.id);
      assert.equal(typeof sticker.name, "string", `${label}: name`);
      assert.ok(sticker.name.length > 0, `${label}: name`);
      // The name is all a screen reader, the layer list and 照片上的貼紙 have to tell two stickers apart.
      assert.equal(names.has(sticker.name), false, `${label}: duplicate name ${sticker.name}`);
      names.add(sticker.name);
      assert.ok(Array.isArray(sticker.viewBox) && sticker.viewBox.length === 2, `${label}: viewBox`);
      assert.ok(sticker.viewBox.every((n) => Number.isFinite(n) && n > 0), `${label}: viewBox numbers`);
      assert.equal(typeof sticker.d, "string", `${label}: d`);
      assert.ok(sticker.d.trim().length > 0, `${label}: d is empty`);
      assert.match(sticker.color, /^#[0-9a-fA-F]{6}$/, `${label}: color`);
      if (sticker.fillRule !== undefined) assert.ok(["nonzero", "evenodd"].includes(sticker.fillRule), `${label}: fillRule`);
    }
  });
}

test("the speech bubbles keep their ids under their names: filled is 對話框, outlined is 框", async () => {
  const bubbles = await loadStickerPack("bubbles");
  const name = (id) => findPackSticker(bubbles, id)?.name;
  // Saved works point at the id, so a name can change and an id cannot.
  assert.deepEqual(
    ["round", "round-outline", "rect", "rect-outline", "shout", "shout-outline"].map(name),
    ["圓形對話框", "圓形框", "方形對話框", "方形框", "爆炸對話框", "爆炸框"],
  );
  for (const sticker of bubbles.stickers) assert.ok(!sticker.name.includes("外框"), sticker.name);
});
