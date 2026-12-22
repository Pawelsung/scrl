import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FONT_FAMILY,
  ECHO_TAP_MS,
  MAX_OVERLAYS,
  STICKER_SIZE_MAX,
  TEXT_LINE_HEIGHT,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  applyMatrix,
  boxOnSurface,
  createStickerOverlay,
  createTextOverlay,
  exportedOverlays,
  isEchoTap,
  isEmptyText,
  hitTest,
  invertMatrix,
  isMirrored,
  matrixScale,
  moveOverlay,
  normalizeAngle,
  normalizeOverlays,
  overlayBox,
  overlayLabel,
  photoToSurface,
  placement,
  removeOverlay,
  replaceOverlay,
  surfaceToPhoto,
  textLayout,
  toLocal,
  transformOverlay,
} from "../src/retouch/overlays.js";
import { NEUTRAL_CROP, cropView, flipCrop, normalizeCrop, rotateCrop } from "../src/retouch/cropMath.js";
import { NEUTRAL_PARAMS, isNeutralParams, normalizeParams } from "../src/retouch/engine/params.js";
import { fontRequests } from "../src/lib/webFonts.js";

const photo = { width: 400, height: 300 };
const aspect = photo.width / photo.height;
const near = (actual, expected, eps = 1e-6) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) <= eps, `${actual} is not ${expected}`));
};
const text = (patch) => createTextOverlay("t1", { x: 0.5, y: 0.5 }, patch);
const arrow = { id: "straight", viewBox: [200, 50], color: "#ff0000" };
const sticker = (patch) => createStickerOverlay("s1", { x: 0.5, y: 0.5 }, "arrows", arrow, patch);
// Where the photo point (x, y) shows up in the picture a crop produces.
const shown = (crop, x, y, size = photo) => {
  const view = cropView(crop, size);
  return { view, at: applyMatrix(photoToSurface(view.uvMatrix, aspect, view.width, view.height), x, y) };
};

test("a text overlay is normalised field by field", () => {
  const [clean] = normalizeOverlays([{ id: "a", type: "text", x: "0.25", y: 2, size: 9, rotation: 540, text: 12, fontStyle: "heavy", align: "middle", fill: "RED", strokeWidth: 99, strokeColor: "#ABCDEF" }]);
  assert.deepEqual(clean, {
    id: "a",
    type: "text",
    x: 0.25,
    y: 1,
    size: TEXT_SIZE_MAX,
    rotation: 180,
    flip: false,
    text: "12",
    fontFamily: DEFAULT_FONT_FAMILY,
    fontStyle: "normal",
    align: "center",
    fill: "#ffffff",
    lineHeight: TEXT_LINE_HEIGHT,
    letterSpacing: 0,
    bgColor: "",
    strokeWidth: 24,
    strokeColor: "#abcdef",
  });
  // Normalising twice changes nothing, so undo snapshots compare equal.
  assert.deepEqual(normalizeOverlays([clean]), [clean]);
});

test("a sticker overlay keeps its pack, artwork shape and colour", () => {
  const made = sticker();
  assert.deepEqual(made, { id: "s1", type: "sticker", x: 0.5, y: 0.5, size: 0.25, rotation: 0, flip: false, packId: "arrows", stickerId: "straight", ratio: 4, fill: "#ff0000", opacity: 1 });
  assert.equal(normalizeOverlays([{ ...made, size: 99 }])[0].size, STICKER_SIZE_MAX);
  assert.equal(normalizeOverlays([{ ...made, opacity: 0 }])[0].opacity, 1);
  assert.equal(normalizeOverlays([{ ...made, opacity: 0.01 }])[0].opacity, 0.1);
});

test("broken, unknown and duplicate overlays are dropped; the oldest go first", () => {
  const good = text();
  assert.deepEqual(normalizeOverlays("nope"), []);
  assert.deepEqual(
    normalizeOverlays([null, { ...good, type: "video" }, { ...good, id: "Bad Id" }, { ...good, x: NaN }, { ...sticker(), packId: "../x" }, good, { ...good, text: "again" }]),
    [good],
  );
  const many = Array.from({ length: MAX_OVERLAYS + 3 }, (_, i) => text({ id: `t${i}` }));
  const kept = normalizeOverlays(many);
  assert.equal(kept.length, MAX_OVERLAYS);
  assert.equal(kept[0].id, "t3");
});

test("angles fold into -180..180", () => {
  assert.equal(normalizeAngle(190), -170);
  assert.equal(normalizeAngle(-180), 180);
  assert.equal(normalizeAngle(360), 0);
  assert.equal(normalizeAngle("x"), 0);
  assert.equal(normalizeAngle(12.34), 12.3);
});

test("params carry overlays, and any overlay makes them not neutral", () => {
  assert.deepEqual(NEUTRAL_PARAMS.overlays, []);
  assert.deepEqual(normalizeParams({}).overlays, []);
  assert.equal(isNeutralParams(NEUTRAL_PARAMS), true);
  const params = normalizeParams({ ...NEUTRAL_PARAMS, overlays: [text()] });
  assert.equal(params.overlays.length, 1);
  assert.equal(isNeutralParams(params), false);
  // The rest of the params are exactly what they were without overlays.
  const { overlays, ...rest } = params;
  const { overlays: none, ...plain } = normalizeParams(NEUTRAL_PARAMS);
  assert.deepEqual(rest, plain);
});

test("text overlays name their fonts the way the slicer's font loader expects", () => {
  const requests = fontRequests([text({ fontFamily: '"Noto Sans TC", sans-serif', fontStyle: "bold", text: "哈囉" }), sticker()]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].font.id, "noto-sans-tc");
  assert.equal(requests[0].weight, 700);
});

test("with no crop, photo units map straight onto the surface", () => {
  const m = photoToSurface(null, aspect, 800, 600);
  near(applyMatrix(m, 0, 0), [0, 0]);
  near(applyMatrix(m, aspect, 1), [800, 600]);
  near(applyMatrix(m, aspect / 2, 0.25), [400, 150]);
  assert.equal(matrixScale(m), 600);
  assert.equal(isMirrored(m), false);
  near(applyMatrix(surfaceToPhoto(null, aspect, 800, 600), 200, 300), [aspect / 4, 0.5]);
});

test("a matrix and its inverse undo each other", () => {
  const m = [2, 1, -1, 3, 10, -4];
  const back = invertMatrix(m);
  near(applyMatrix(back, ...applyMatrix(m, 0.3, -7)), [0.3, -7]);
});

test("a cropped picture shows an overlay at the same place on the photo", () => {
  // The right half of the photo, lower half: the photo's centre is the crop's top-left corner.
  const crop = normalizeCrop({ ...NEUTRAL_CROP, x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
  const { view, at } = shown(crop, aspect / 2, 0.5);
  assert.deepEqual([view.width, view.height], [200, 150]);
  near(at, [0, 0]);
  // A point at three quarters lands in the middle of the crop.
  near(shown(crop, aspect * 0.75, 0.75).at, [100, 75]);
  // Something outside the crop is simply off the surface.
  assert.ok(shown(crop, 0.1, 0.1).at[0] < 0);
});

test("a quarter turn and a mirror carry the overlay with the photo", () => {
  // Photo point a quarter in from the left, a quarter down.
  const px = aspect * 0.25;
  const py = 0.25;
  const turned = shown(rotateCrop(NEUTRAL_CROP, 1, photo), px, py);
  assert.deepEqual([turned.view.width, turned.view.height], [300, 400]);
  // Clockwise: the photo's top-left corner is now top-right.
  near(turned.at, [225, 100]);
  assert.equal(isMirrored(photoToSurface(turned.view.uvMatrix, aspect, 300, 400)), false);

  const mirrored = shown(flipCrop(NEUTRAL_CROP, "x"), px, py);
  near(mirrored.at, [300, 75]);
  assert.equal(isMirrored(photoToSurface(mirrored.view.uvMatrix, aspect, 400, 300)), true);
});

test("the preview and the full-size export place an overlay at the same fraction", () => {
  const crop = normalizeCrop({ ...rotateCrop(NEUTRAL_CROP, 1, photo), x: 0.1, y: 0.2, width: 0.6, height: 0.5, straighten: 7 });
  const full = { width: 4000, height: 3000 };
  const small = cropView(crop, photo);
  const large = cropView(crop, full);
  const a = applyMatrix(photoToSurface(small.uvMatrix, aspect, small.width, small.height), 0.7, 0.4);
  const b = applyMatrix(photoToSurface(large.uvMatrix, aspect, large.width, large.height), 0.7, 0.4);
  // Within the rounding of the output size to whole pixels.
  near([a[0] / small.width, a[1] / small.height], [b[0] / large.width, b[1] / large.height], 0.01);
});

test("a text's box follows its lines, size and outline", () => {
  const layout = textLayout({ text: "ab\nabcd\n" }, (line) => line.length * 0.5);
  assert.deepEqual(layout.lines, ["ab", "abcd", ""]);
  assert.deepEqual(layout.widths, [1, 2, 0]);
  assert.equal(layout.width, 2);
  near([layout.height], [3 * TEXT_LINE_HEIGHT]);
  const box = overlayBox(text({ size: 0.1, strokeWidth: 10 }), layout);
  near([box.width, box.height], [0.21, 0.37]);
  // An empty text still has something to grab.
  const empty = overlayBox(text({ text: "", size: 0.1, strokeWidth: 0 }), textLayout({ text: "" }, () => 0));
  near([empty.width, empty.height], [0.05, 0.12]);
});

test("a sticker's box takes its longer side from the size", () => {
  assert.deepEqual(overlayBox(sticker({ size: 0.4 })), { width: 0.4, height: 0.1 });
  assert.deepEqual(overlayBox(sticker({ size: 0.4, ratio: 0.5 })), { width: 0.2, height: 0.4 });
});

test("hit testing respects rotation, order and slack", () => {
  const boxOf = (item) => overlayBox(item);
  const wide = sticker({ id: "wide", x: 0.5, y: 0.5, size: 0.4 }); // 0.4 × 0.1
  assert.equal(hitTest([wide], boxOf, { x: 0.68, y: 0.5 }), "wide");
  assert.equal(hitTest([wide], boxOf, { x: 0.5, y: 0.58 }), null);
  assert.equal(hitTest([wide], boxOf, { x: 0.5, y: 0.58 }, 0.05), "wide");
  // Turned a quarter, the long side runs down the photo.
  const tall = { ...wide, rotation: 90 };
  assert.equal(hitTest([tall], boxOf, { x: 0.5, y: 0.68 }), "wide");
  assert.equal(hitTest([tall], boxOf, { x: 0.68, y: 0.5 }), null);
  near(Object.values(toLocal(tall, { x: 0.5, y: 0.6 })), [0.1, 0]);
  // The one added last is on top.
  const top = sticker({ id: "top", x: 0.5, y: 0.5, size: 0.1 });
  assert.equal(hitTest([wide, top], boxOf, { x: 0.5, y: 0.5 }), "top");
  assert.equal(hitTest([wide, top], boxOf, { x: 0.65, y: 0.5 }), "wide");
  assert.equal(hitTest([], boxOf, { x: 0.5, y: 0.5 }), null);
});

test("dragging moves by the same distance on screen whatever the crop, and stays on the photo", () => {
  const plain = surfaceToPhoto(null, aspect, 800, 600);
  const moved = moveOverlay(text(), 60, -30, plain, aspect);
  near([moved.x, moved.y], [0.6, 0.45]);
  // Turned a quarter clockwise, a drag to the right on screen runs up the photo.
  const view = cropView(rotateCrop(NEUTRAL_CROP, 1, photo), photo);
  const turned = moveOverlay(text(), 60, 0, surfaceToPhoto(view.uvMatrix, aspect, 300, 400), aspect);
  near([turned.x, turned.y], [0.5, 0.3]);
  const stopped = moveOverlay(text(), 99999, 99999, plain, aspect);
  near([stopped.x, stopped.y], [aspect, 1]);
});

test("the corner handle scales by distance and turns by angle", () => {
  const centre = { x: 100, y: 100 };
  const bigger = transformOverlay(text({ size: 0.1 }), centre, { x: 150, y: 100 }, { x: 200, y: 100 });
  assert.equal(bigger.size, 0.2);
  assert.equal(bigger.rotation, 0);
  const turned = transformOverlay(text({ size: 0.1 }), centre, { x: 150, y: 100 }, { x: 100, y: 150 });
  assert.equal(turned.size, 0.1);
  assert.equal(turned.rotation, 90);
  // On a mirrored picture the same gesture turns the other way on the photo.
  assert.equal(transformOverlay(text({ size: 0.1 }), centre, { x: 150, y: 100 }, { x: 100, y: 150 }, true).rotation, -90);
  assert.equal(transformOverlay(text({ size: 0.1 }), centre, { x: 150, y: 100 }, { x: 100.001, y: 100 }).size, TEXT_SIZE_MIN);
  const same = text();
  assert.equal(transformOverlay(same, centre, centre, { x: 5, y: 5 }), same);
});

test("the selection box lands where the overlay is drawn", () => {
  const item = sticker({ x: 1, y: 0.5, size: 0.4, rotation: 90 });
  const box = boxOnSurface(item, overlayBox(item), photoToSurface(null, aspect, 800, 600));
  near([box.cx, box.cy, box.width, box.height], [600, 300, 240, 60]);
  near(box.matrix, [0, 1, -1, 0]);
  // Mirrored, the box is flipped rather than turned the wrong way.
  const view = cropView(flipCrop(NEUTRAL_CROP, "x"), photo);
  const flipped = boxOnSurface({ ...item, rotation: 0 }, overlayBox(item), photoToSurface(view.uvMatrix, aspect, 800, 600));
  near([flipped.cx, flipped.cy], [200, 300]);
  near(flipped.matrix, [-1, 0, 0, 1]);
  // An overlay that is itself flipped reads normally there, and so does its box.
  const readable = boxOnSurface({ ...item, rotation: 0, flip: true }, overlayBox(item), photoToSurface(view.uvMatrix, aspect, 800, 600));
  near(readable.matrix, [1, 0, 0, 1]);
});

test("a new overlay is upright and readable in the picture as shown", () => {
  const frame = { width: 800, height: 600 };
  const plain = placement(surfaceToPhoto(null, aspect, 800, 600), { x: 400, y: 300 }, frame, aspect);
  near([plain.x, plain.y, plain.rotation, plain.scale], [aspect / 2, 0.5, 0, 1]);
  assert.equal(plain.flip, false);

  // Turned a quarter clockwise: upright on screen is a quarter anticlockwise on the photo.
  const turnedView = cropView(rotateCrop(NEUTRAL_CROP, 1, photo), photo);
  const turned = placement(surfaceToPhoto(turnedView.uvMatrix, aspect, 300, 400), { x: 150, y: 200 }, { width: 300, height: 400 }, aspect);
  near([turned.x, turned.y, turned.rotation], [aspect / 2, 0.5, -90]);
  near([turned.scale], [1]);

  // Mirrored: the overlay is flipped on the photo, so it reads normally.
  const mirrorView = cropView(flipCrop(NEUTRAL_CROP, "x"), photo);
  const mirrored = placement(surfaceToPhoto(mirrorView.uvMatrix, aspect, 800, 600), { x: 200, y: 300 }, frame, aspect);
  assert.equal(mirrored.flip, true);
  near([mirrored.x, mirrored.rotation], [aspect * 0.75, 0]);

  // Cropped to a quarter, a new overlay is sized for what is left; off the edge it is pulled back.
  const cropped = cropView(normalizeCrop({ ...NEUTRAL_CROP, width: 0.5, height: 0.5 }), photo);
  const small = placement(surfaceToPhoto(cropped.uvMatrix, aspect, 800, 600), { x: -500, y: 300 }, frame, aspect);
  near([small.scale, small.x, small.y], [0.5, 0, 0.25]);
});

test("replacing and removing leave the others alone", () => {
  const list = [text({ id: "a" }), text({ id: "b" })];
  assert.equal(replaceOverlay(list, "b", { text: "x" })[1].text, "x");
  assert.equal(replaceOverlay(list, "b", { text: "x" })[0], list[0]);
  assert.deepEqual(removeOverlay(list, "a"), [list[1]]);
});

test("a new text is empty, and an empty text is left out of the export", () => {
  const fresh = text();
  assert.equal(fresh.text, "");
  assert.ok(isEmptyText(fresh));
  assert.ok(isEmptyText(text({ text: " \n " })));
  assert.ok(!isEmptyText(text({ text: "hi" })));
  assert.ok(!isEmptyText(sticker()));
  const written = { ...text({ text: "hi" }), id: "t2" };
  assert.deepEqual(exportedOverlays([fresh, written, sticker()]).map((item) => item.id), ["t2", "s1"]);
});

test("list labels are short", () => {
  assert.equal(overlayLabel(text({ text: "一二三四五六七八九十" })), "一二三四五六七八…");
  assert.equal(overlayLabel(text({ text: "  hi\nthere " })), "hi there");
  assert.equal(overlayLabel(text({ text: " " })), "新文字");
  assert.equal(overlayLabel(text()), "新文字");
  assert.equal(overlayLabel(sticker(), "直箭頭"), "直箭頭");
  assert.equal(overlayLabel(sticker()), "貼紙");
});

test("a tap right after a delete is the delete's own double tap", () => {
  // Nothing was deleted yet.
  assert.ok(!isEchoTap(0, 50));
  assert.ok(isEchoTap(1000, 1000));
  assert.ok(isEchoTap(1000, 1000 + ECHO_TAP_MS - 1));
  assert.ok(!isEchoTap(1000, 1000 + ECHO_TAP_MS));
  assert.ok(!isEchoTap(1000, 5000));
  // A clock that went backwards is not a double tap.
  assert.ok(!isEchoTap(1000, 900));
});
