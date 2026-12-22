import test from "node:test";
import assert from "node:assert/strict";
import { FONT_OPTIONS } from "../src/constants/editor.js";
import { TEXT_LETTER_SPACING, TEXT_PLATE_PAD, TEXT_PLATE_RADIUS, TEXT_PRESETS, TEXT_STROKE_WIDTH, withTextDefaults } from "../src/constants/textStyle.js";
import {
  DEFAULT_TEXT_SIZE,
  MAX_TEXT_STROKE,
  TEXT_LINE_HEIGHT,
  TEXT_SIZE_MAX,
  createTextOverlay,
  normalizeOverlays,
  overlayBox,
  photoToSurface,
  presetPatch,
  splitCharacters,
  textLayout,
} from "../src/retouch/overlays.js";

const near = (actual, expected, eps = 1e-6) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) <= eps, `${actual} is not ${expected}`));
};
const text = (patch) => createTextOverlay("t1", { x: 0.5, y: 0.5 }, patch);
const preset = (id) => TEXT_PRESETS.find((entry) => entry.id === id).style;
// Every character is half a font size wide.
const measure = (string) => [...string].length * 0.5;

// ---- 切圖: a text saved before an option existed ---------------------------

test("a 切圖 text with fields missing shows the values it is drawn with", () => {
  const old = { id: "text-1", type: "text", text: "hi", fontSize: 40, x: 10, y: 20, width: 300 };
  assert.deepEqual(withTextDefaults(old), {
    ...old,
    fontFamily: FONT_OPTIONS[0].value,
    fontStyle: "normal",
    align: "left",
    fill: "#111111",
    lineHeight: 1,
    letterSpacing: 0,
    bgColor: "",
    strokeWidth: 0,
    strokeColor: "#ffffff",
  });
  // What is already set is left as it is.
  const full = { ...old, fontFamily: "Georgia, serif", fontStyle: "bold", align: "right", fill: "#ff0000", lineHeight: 1.5, letterSpacing: 6, bgColor: "#2b2622", strokeWidth: 4, strokeColor: "#000000" };
  assert.deepEqual(withTextDefaults(full), full);
  assert.equal(withTextDefaults({ type: "text" }).text, "");
});

test("the ready-made looks only set what the controls can show", () => {
  const fields = new Set(["fontSize", "fontStyle", "lineHeight", "letterSpacing", "fill", "bgColor", "strokeColor", "strokeWidth"]);
  assert.deepEqual(TEXT_PRESETS.map((entry) => entry.label), ["標題", "副標", "內文", "標籤", "描邊"]);
  for (const entry of TEXT_PRESETS) for (const key of Object.keys(entry.style)) assert.ok(fields.has(key), `${entry.id} sets ${key}`);
});

test("標題, 副標 and 內文 keep a text's colour and outline, and take its plate off", () => {
  for (const id of ["title", "subtitle", "body"]) {
    assert.deepEqual(Object.keys(preset(id)).sort(), ["bgColor", "fontSize", "fontStyle", "letterSpacing", "lineHeight"], id);
    assert.equal(preset(id).bgColor, "", id);
  }
  // 切圖 lays the look over the text as it is: a 標籤 made into a 標題 loses
  // the dark plate, and keeps its ink and outline.
  const slide = withTextDefaults({ type: "text", text: "hi", fontSize: 64, fill: "#ff0000", bgColor: "#00ff00", strokeWidth: 6, strokeColor: "#0000ff" });
  const titled = { ...slide, ...preset("title") };
  assert.deepEqual(
    { fill: titled.fill, bgColor: titled.bgColor, strokeWidth: titled.strokeWidth, strokeColor: titled.strokeColor },
    { fill: "#ff0000", bgColor: "", strokeWidth: 6, strokeColor: "#0000ff" },
  );
  assert.deepEqual({ fontSize: titled.fontSize, fontStyle: titled.fontStyle, lineHeight: titled.lineHeight, letterSpacing: titled.letterSpacing, bgColor: titled.bgColor }, preset("title"));
  const tagged = { ...slide, ...preset("tag") };
  for (const id of ["title", "subtitle", "body"]) assert.equal({ ...tagged, ...preset(id) }.bgColor, "", `標籤, then ${id}`);
  // 修圖: a new text stays white with its dark outline, and a 標籤 loses its plate.
  const fresh = text({ text: "hi" });
  for (const id of ["title", "subtitle", "body"]) {
    const [made] = normalizeOverlays([{ ...fresh, ...presetPatch(preset(id), 0.08) }]);
    assert.deepEqual(
      { fill: made.fill, bgColor: made.bgColor, strokeWidth: made.strokeWidth, strokeColor: made.strokeColor },
      { fill: fresh.fill, bgColor: "", strokeWidth: fresh.strokeWidth, strokeColor: fresh.strokeColor },
      id,
    );
    const [tag] = normalizeOverlays([{ ...fresh, ...presetPatch(preset("tag"), 0.08) }]);
    assert.equal(tag.bgColor, "#2b2622");
    const [plain] = normalizeOverlays([{ ...tag, ...presetPatch(preset(id), 0.08) }]);
    assert.deepEqual({ fill: plain.fill, bgColor: plain.bgColor, strokeWidth: plain.strokeWidth }, { fill: tag.fill, bgColor: "", strokeWidth: tag.strokeWidth }, `標籤, then ${id}`);
  }
  // 標籤 and 描邊 are looks of colour: they still set them.
  assert.deepEqual({ fill: preset("tag").fill, bgColor: preset("tag").bgColor, strokeWidth: preset("tag").strokeWidth }, { fill: "#fff8f4", bgColor: "#2b2622", strokeWidth: 0 });
  assert.deepEqual(
    { fill: preset("outline").fill, bgColor: preset("outline").bgColor, strokeWidth: preset("outline").strokeWidth, strokeColor: preset("outline").strokeColor },
    { fill: "#2b2622", bgColor: "", strokeWidth: 10, strokeColor: "#ffffff" },
  );
});

// ---- 修圖: the data ---------------------------------------------------------

test("a 修圖 text saved before 行距, 字距 and 底色 keeps the look it had", () => {
  const saved = { id: "a", type: "text", x: 0.4, y: 0.5, size: 0.1, rotation: 0, flip: false, text: "hi", fontFamily: "Georgia, serif", fontStyle: "bold", align: "center", fill: "#ffffff", strokeWidth: 8, strokeColor: "#2b2622" };
  const [clean] = normalizeOverlays([saved]);
  assert.deepEqual(clean, { ...saved, lineHeight: TEXT_LINE_HEIGHT, letterSpacing: 0, bgColor: "" });
  // The box it is picked up by is the one it had: its lines at the old pitch, plus the outline.
  const box = overlayBox(clean, textLayout(clean, measure));
  near([box.width, box.height], [(1 + 0.08) * 0.1, (TEXT_LINE_HEIGHT + 0.08) * 0.1]);
});

test("行距, 字距 and 底色 are kept within what the controls offer", () => {
  const [clean] = normalizeOverlays([{ ...text(), lineHeight: 9, letterSpacing: 99.6, bgColor: "#ABCDEF" }]);
  assert.equal(clean.lineHeight, 2.4);
  assert.equal(clean.letterSpacing, TEXT_LETTER_SPACING.max);
  assert.equal(clean.bgColor, "#abcdef");
  const [low] = normalizeOverlays([{ ...text(), lineHeight: 0.1, letterSpacing: -50, bgColor: "red" }]);
  assert.equal(low.lineHeight, 0.8);
  assert.equal(low.letterSpacing, TEXT_LETTER_SPACING.min);
  assert.equal(low.bgColor, "");
  assert.equal(normalizeOverlays([{ ...text(), lineHeight: 1.449 }])[0].lineHeight, 1.45);
  assert.equal(MAX_TEXT_STROKE, TEXT_STROKE_WIDTH.max);
  // A new text starts with the pitch every text had, no spacing and no plate.
  const fresh = text();
  assert.deepEqual([fresh.lineHeight, fresh.letterSpacing, fresh.bgColor], [TEXT_LINE_HEIGHT, 0, ""]);
  assert.deepEqual(normalizeOverlays([fresh]), [fresh]);
});

test("a ready-made look keeps its proportions on a photo", () => {
  // 切圖's 標題 is 96px against a starting 64px: half as large again as a new text.
  const title = presetPatch(preset("title"), 0.08);
  assert.deepEqual(title, { size: 0.12, fontStyle: "bold", lineHeight: 1.1, letterSpacing: 0, bgColor: "" });
  // Spacing and outline are read against the look's own font size.
  const tag = presetPatch(preset("tag"), 0.08);
  assert.deepEqual(tag, { size: 0.04, fontStyle: "bold", lineHeight: 1.2, letterSpacing: 19, fill: "#fff8f4", bgColor: "#2b2622", strokeWidth: 0 });
  const outline = presetPatch(preset("outline"), 0.08);
  assert.equal(outline.strokeWidth, 10);
  assert.equal(outline.strokeColor, "#ffffff");
  assert.equal(presetPatch(preset("subtitle"), 0.08).letterSpacing, 4);
  // The size follows the photo as it is shown, and stays within a text's limits.
  assert.equal(presetPatch(preset("title"), 0.04).size, 0.06);
  assert.equal(presetPatch(preset("title"), 0.9).size, TEXT_SIZE_MAX);
  assert.equal(presetPatch(preset("body")).size, (DEFAULT_TEXT_SIZE * 36) / 64);
  // Every look gives a text that normalising leaves alone.
  for (const entry of TEXT_PRESETS) {
    const made = normalizeOverlays([{ ...text({ text: "hi" }), ...presetPatch(entry.style, 0.08) }])[0];
    assert.deepEqual(normalizeOverlays([made]), [made]);
    // A look that says nothing about the plate leaves the text's own.
    assert.equal(made.bgColor, entry.style.bgColor ?? "");
  }
});

// ---- 修圖: the layout -------------------------------------------------------

test("行距 sets the pitch of the lines", () => {
  const layout = textLayout({ text: "ab\ncd", lineHeight: 2 }, measure);
  assert.equal(layout.lineHeight, 2);
  assert.equal(layout.height, 4);
  assert.equal(layout.glyphs, null);
  assert.equal(textLayout({ text: "ab\ncd" }, measure).height, 2 * TEXT_LINE_HEIGHT);
});

test("字距 sets the characters apart, with no room after the last", () => {
  const layout = textLayout({ text: "abc\n\nab", letterSpacing: 20 }, measure);
  assert.equal(layout.spacing, 0.2);
  near(layout.widths, [1.9, 0, 1.2]);
  near([layout.width], [1.9]);
  assert.deepEqual(layout.glyphs.map((line) => line.map((glyph) => glyph.char)), [["a", "b", "c"], [], ["a", "b"]]);
  near(layout.glyphs[0].map((glyph) => glyph.x), [0, 0.7, 1.4]);
  // Pulled together, a line is never narrower than nothing.
  const tight = textLayout({ text: "ab", letterSpacing: -4 }, measure);
  near([tight.width], [0.96]);
  assert.equal(textLayout({ text: "ab", letterSpacing: -4 }, () => 0.01).width, 0);
  // An emoji made of several code points is one character.
  assert.deepEqual(splitCharacters("a👨‍👩‍👧b"), ["a", "👨‍👩‍👧", "b"]);
});

test("a text's box grows with its plate", () => {
  const layout = textLayout({ text: "abcd" }, measure);
  const plain = overlayBox(text({ size: 0.1, strokeWidth: 0 }), layout);
  near([plain.width, plain.height], [0.2, 0.12]);
  const plated = overlayBox(text({ size: 0.1, strokeWidth: 0, bgColor: "#2b2622" }), layout);
  near([plated.width, plated.height], [0.2 + TEXT_PLATE_PAD * 0.2, 0.12 + TEXT_PLATE_PAD * 0.2]);
  // The plate reaches past any outline, so the two do not add up.
  const both = overlayBox(text({ size: 0.1, strokeWidth: 24, bgColor: "#2b2622" }), layout);
  assert.deepEqual(both, plated);
});

// ---- 修圖: what is painted (the preview and the export share drawOverlays) ---

// A canvas that writes down what it is asked to draw. Text is 50px a
// character at the 100px font the painter lays out with.
function recorder() {
  const calls = [];
  const state = { fillStyle: "", strokeStyle: "", lineWidth: 1, textAlign: "start", font: "" };
  const path = [];
  const ctx = {
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath: () => (path.length = 0),
    moveTo: (x, y) => path.push([x, y]),
    arcTo: (x1, y1) => path.push([x1, y1]),
    closePath() {},
    fill: () => calls.push({ op: "fill", fillStyle: state.fillStyle, corners: path.map((point) => [...point]) }),
    fillText: (string, x, y) => calls.push({ op: "fillText", string, x, y, fillStyle: state.fillStyle, textAlign: state.textAlign }),
    strokeText: (string, x, y) => calls.push({ op: "strokeText", string, x, y, strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, textAlign: state.textAlign }),
    measureText: (string) => ({ width: [...string].length * 50 }),
  };
  for (const key of Object.keys(state)) Object.defineProperty(ctx, key, { get: () => state[key], set: (value) => (state[key] = value) });
  return { ctx, calls };
}

globalThis.document = { createElement: () => ({ getContext: () => recorder().ctx }) };
const { drawOverlays, measureOverlay } = await import("../src/retouch/overlayDraw.js");
const paint = (...overlays) => {
  const { ctx, calls } = recorder();
  drawOverlays(ctx, overlays, photoToSurface(null, 1, 1000, 1000));
  return calls;
};

test("a text with none of the new options is painted as before: whole lines at the old pitch", () => {
  const calls = paint(text({ text: "ab\ncd", strokeWidth: 8 }));
  assert.deepEqual(calls.map((call) => call.op), ["strokeText", "strokeText", "fillText", "fillText"]);
  assert.deepEqual(calls.filter((call) => call.op === "fillText").map((call) => [call.string, call.x, call.y, call.textAlign]), [
    ["ab", 0, -60, "center"],
    ["cd", 0, 60, "center"],
  ]);
  assert.equal(calls[0].lineWidth, 8);
});

test("行距 moves the painted lines apart", () => {
  const ys = paint(text({ text: "ab\ncd", strokeWidth: 0, lineHeight: 2 })).map((call) => call.y);
  assert.deepEqual(ys, [-100, 100]);
});

test("字距 paints the characters one by one, outline first", () => {
  const calls = paint(text({ text: "abc", strokeWidth: 6, letterSpacing: 20, align: "center" }));
  assert.deepEqual(calls.map((call) => `${call.op}:${call.string}`), ["strokeText:a", "strokeText:b", "strokeText:c", "fillText:a", "fillText:b", "fillText:c"]);
  // 3 × 50 wide plus 2 × 20 between: 190, centred on the text's middle.
  near(calls.slice(3).map((call) => call.x), [-95, -25, 45]);
  assert.ok(calls.every((call) => call.textAlign === "left"));
  // Each line starts from its own end of the block.
  const right = paint(text({ text: "abc\na", strokeWidth: 0, letterSpacing: 20, align: "right" }));
  near(right.map((call) => call.x), [-95, -25, 45, 45]);
  const left = paint(text({ text: "abc\na", strokeWidth: 0, letterSpacing: 20, align: "left" }));
  near(left.map((call) => call.x), [-95, -25, 45, -95]);
});

test("底色 paints a plate under the whole text, before its letters", () => {
  const calls = paint(text({ text: "abcd\nab", strokeWidth: 0, bgColor: "#2b2622", fill: "#fff8f4" }));
  assert.deepEqual(calls.map((call) => call.op), ["fill", "fillText", "fillText"]);
  assert.equal(calls[0].fillStyle, "#2b2622");
  assert.equal(calls[1].fillStyle, "#fff8f4");
  // The block is 200 × 240; the plate reaches 32 past it on every side.
  const xs = calls[0].corners.map((point) => point[0]);
  const ys = calls[0].corners.map((point) => point[1]);
  near([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [-100 - TEXT_PLATE_PAD * 100, 100 + TEXT_PLATE_PAD * 100, -120 - TEXT_PLATE_PAD * 100, 120 + TEXT_PLATE_PAD * 100]);
  near([calls[0].corners[0][0]], [-132 + TEXT_PLATE_RADIUS * 100]);
});

test("a text nobody typed into paints nothing, plate included, and its hint is measured plainly", () => {
  assert.deepEqual(paint(text({ bgColor: "#2b2622", letterSpacing: 20 })), []);
  const plain = measureOverlay(text({ size: 0.1, strokeWidth: 0 }));
  assert.deepEqual(measureOverlay(text({ size: 0.1, strokeWidth: 0, bgColor: "#2b2622", letterSpacing: 40 })), plain);
  // Once it has words, the plate and the spacing count.
  const written = measureOverlay(text({ text: "ab", size: 0.1, strokeWidth: 0, bgColor: "#2b2622", letterSpacing: 40 }));
  near([written.width, written.height], [(1.4 + TEXT_PLATE_PAD * 2) * 0.1, (TEXT_LINE_HEIGHT + TEXT_PLATE_PAD * 2) * 0.1]);
});
