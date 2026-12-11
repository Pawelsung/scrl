import assert from "node:assert/strict";
import { test } from "node:test";
import { ProjectValidationError, sanitizeProject } from "../src/lib/projectSchema.js";

const PHOTO = `data:image/png;base64,${"A".repeat(20000)}`;
const base = (extra) => ({ slides: 3, ratioKey: "4:5", ...extra });
const slot = (extra) => ({ id: "s1", x: 0, y: 0, width: 200, height: 300, ...extra });
const image = (extra) => ({ id: "e1", type: "image", x: 0, y: 0, width: 100, height: 100, src: PHOTO, ...extra });

test("inline photos longer than the text limit are kept whole", () => {
  const out = sanitizeProject(base({ elements: [image()], templateSlots: [slot({ imageSrc: PHOTO })] }));
  assert.equal(out.elements[0].src, PHOTO);
  assert.equal(out.templateSlots[0].imageSrc, PHOTO);
});

test("remote or malformed photo sources are dropped", () => {
  const out = sanitizeProject(
    base({
      elements: [image({ src: "https://example.com/a.png" })],
      templateSlots: [slot({ imageSrc: "javascript:alert(1)" })],
    })
  );
  assert.equal(out.elements.length, 0);
  assert.equal("imageSrc" in out.templateSlots[0], false);
});

test("long text is still limited", () => {
  const out = sanitizeProject(base({ elements: [{ id: "t1", type: "text", x: 0, y: 0, text: "字".repeat(9000) }] }));
  assert.equal(out.elements[0].text.length, 5000);
});

test("frames without a usable box are dropped", () => {
  const out = sanitizeProject(
    base({
      templateSlots: [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 0, y: 0, width: 0, height: 100 },
        { id: "c", x: 0, y: 0, width: -5, height: 100 },
        { id: "d", y: 0, width: 10, height: 10 },
        slot({ id: "ok" }),
      ],
    })
  );
  assert.deepEqual(out.templateSlots.map((item) => item.id), ["ok"]);
});

test("numbers are clamped to what the editor can produce", () => {
  const out = sanitizeProject(
    base({
      elements: [
        { id: "t1", type: "text", x: 1e308, y: -1e308, width: 1e12, fontSize: 1e9, opacity: 7, rotation: 725 },
        { id: "t2", type: "text", x: 0, y: 0, fontSize: -5 },
        { id: "t3", type: "text", x: 0, y: 0 },
      ],
      templateSlots: [slot({ imageZoom: 1e9, imageOffsetX: -1e9, imageRotation: -450 })],
    })
  );
  const [t1, t2, t3] = out.elements;
  assert.deepEqual(
    [t1.x, t1.y, t1.width, t1.fontSize, t1.opacity, t1.rotation],
    [100000, -100000, 20000, 2000, 1, 5]
  );
  assert.equal(t2.fontSize, 4);
  assert.equal(t3.fontSize, 40);
  const [s] = out.templateSlots;
  assert.deepEqual([s.imageZoom, s.imageOffsetX, s.imageRotation], [3, -20000, -90]);
});

test("non-finite numbers never reach the canvas", () => {
  const out = sanitizeProject(
    base({ elements: [{ id: "n1", type: "sticker", stickerType: "star", x: NaN, y: 0, width: 10, height: 10 }] })
  );
  assert.equal(out.elements.length, 0);
});

test("elements need a known type, sticker shape and box", () => {
  const out = sanitizeProject(
    base({
      elements: [
        { id: "a", type: "script", x: 0, y: 0 },
        { id: "b", type: "sticker", stickerType: "nope", x: 0, y: 0, width: 10, height: 10 },
        { id: "c", type: "sticker", stickerType: "star", x: 0, y: 0 },
        { id: "d", type: "sticker", stickerType: "star", x: 0, y: 0, width: 10, height: 10 },
      ],
    })
  );
  assert.deepEqual(out.elements.map((item) => item.id), ["d"]);
});

test("duplicate ids are removed across elements and frames", () => {
  const out = sanitizeProject(
    base({
      elements: [
        { id: "dup", type: "text", x: 0, y: 0 },
        { id: "dup", type: "text", x: 5, y: 5 },
      ],
      templateSlots: [slot({ id: "dup" }), slot({ id: "s2" })],
    })
  );
  assert.equal(out.elements.length, 1);
  assert.deepEqual(out.templateSlots.map((item) => item.id), ["s2"]);
});

test("layer order keeps only known kinds", () => {
  const out = sanitizeProject(
    base({
      layerOrder: [{ kind: "element", id: "a", extra: 1 }, { kind: "x", id: "a" }, { kind: "slot" }, "junk", { kind: "slot", id: "s" }],
    })
  );
  assert.deepEqual(out.layerOrder, [{ kind: "element", id: "a" }, { kind: "slot", id: "s" }]);
});

test("unknown settings fall back to defaults", () => {
  const out = sanitizeProject({ slides: 100, ratioKey: "__proto__", backgroundMode: "x", bgPrimary: "red", templateId: "nope" });
  assert.equal(out.slides, 3);
  assert.equal(out.ratioKey, "4:5");
  assert.equal(out.backgroundMode, "solid");
  assert.equal(out.templateId, "blank");
  assert.match(out.bgPrimary, /^#/);
});

test("asset references to missing photos are removed", () => {
  const out = sanitizeProject(
    base({
      images: [{ id: "img1", src: PHOTO, width: 10, height: 10 }],
      elements: [
        { id: "a", type: "image", x: 0, y: 0, width: 10, height: 10, sourceAssetId: "img1" },
        { id: "b", type: "image", x: 0, y: 0, width: 10, height: 10, sourceAssetId: "gone" },
      ],
      templateSlots: [slot({ imageAssetId: "gone" })],
    })
  );
  assert.deepEqual(out.elements.map((item) => item.id), ["a"]);
  assert.equal("imageAssetId" in out.templateSlots[0], false);
});

test("images are omitted from the output when omitted from the input", () => {
  assert.equal("images" in sanitizeProject(base({})), false);
  assert.deepEqual(sanitizeProject(base({ images: [] })).images, []);
});

test("prototype keys are stripped and non-objects rejected", () => {
  const hostile = JSON.parse('{"id":"t","type":"text","x":0,"y":0,"__proto__":{"polluted":true},"constructor":1}');
  const out = sanitizeProject(base({ elements: [hostile] }));
  assert.equal(Object.hasOwn(out.elements[0], "constructor"), false);
  assert.equal({}.polluted, undefined);
  for (const bad of [null, [], "text", 5]) assert.throws(() => sanitizeProject(bad), ProjectValidationError);
});
