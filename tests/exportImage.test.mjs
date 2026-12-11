import assert from "node:assert/strict";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { renderSlideBlobs, renderSlidePreviews, sliceFilename, zipBlobs } from "../src/lib/exportImage.js";
import { IOS_MAX_CANVAS_PIXELS, isAppleTouchDevice, maxSlidesFor } from "../src/lib/canvasLimits.js";

globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);

const fakeStage = (result = () => new Blob(["x"])) => {
  const calls = [];
  return {
    calls,
    toBlob: async (options) => (calls.push(options), result(options)),
    toDataURL: (options) => (calls.push(options), `data:${options.mimeType};x=${options.x}`),
  };
};
const size = { singleW: 1080, singleH: 1350 };

test("file names are zero padded and follow the format", () => {
  assert.equal(sliceFilename(0), "carousel_01.png");
  assert.equal(sliceFilename(9, "jpeg"), "carousel_10.jpg");
  assert.equal(sliceFilename(2, "bmp"), "carousel_03.png");
});

test("each slide is cut from its own column at the requested size and format", async () => {
  const stage = fakeStage();
  const blobs = await renderSlideBlobs(stage, [0, 2], { ...size, pixelRatio: 2, format: "jpeg" });
  assert.equal(blobs.length, 2);
  assert.deepEqual(
    stage.calls.map(({ x, y, width, height, pixelRatio, mimeType, quality }) => [x, y, width, height, pixelRatio, mimeType, quality]),
    [
      [0, 0, 1080, 1350, 2, "image/jpeg", 0.92],
      [2160, 0, 1080, 1350, 2, "image/jpeg", 0.92],
    ]
  );
});

test("PNG is the default and a slide that renders nothing is an error", async () => {
  const stage = fakeStage();
  await renderSlideBlobs(stage, [0], { ...size, pixelRatio: 1 });
  assert.equal(stage.calls[0].mimeType, "image/png");
  await assert.rejects(renderSlideBlobs(fakeStage(() => null), [0, 1], { ...size, pixelRatio: 1 }), /Slide 1/);
});

test("previews are small JPEGs, one per slide", () => {
  const stage = fakeStage();
  const previews = renderSlidePreviews(stage, [0, 1, 2], { ...size, pixelRatio: 0.4 });
  assert.equal(previews.length, 3);
  assert.ok(stage.calls.every((call) => call.mimeType === "image/jpeg" && call.pixelRatio === 0.4));
  assert.deepEqual(stage.calls.map((call) => call.x), [0, 1080, 2160]);
});

test("a preview that comes back empty is an error", () => {
  const stage = { toDataURL: () => "" };
  assert.throws(() => renderSlidePreviews(stage, [0], { ...size, pixelRatio: 0.4 }), /Slide 1/);
});

test("the zip holds every slide under its file name, byte for byte", async () => {
  const zip = await zipBlobs([new Blob(["first"]), new Blob(["second"])], "jpeg");
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.deepEqual(Object.keys(files), ["carousel_01.jpg", "carousel_02.jpg"]);
  assert.equal(new TextDecoder().decode(files["carousel_02.jpg"]), "second");
});

test("slide limits follow the canvas area a device can draw", () => {
  for (const ratio of ["4:5", "1:1", "16:9", "9:16"]) assert.equal(maxSlidesFor(ratio, Infinity), 10);
  assert.equal(maxSlidesFor("9:16", IOS_MAX_CANVAS_PIXELS), 8);
  assert.equal(maxSlidesFor("4:5", IOS_MAX_CANVAS_PIXELS), 10);
  assert.equal(maxSlidesFor("9:16", 1), 2);
  assert.ok(1080 * 1920 * maxSlidesFor("9:16", IOS_MAX_CANVAS_PIXELS) <= IOS_MAX_CANVAS_PIXELS);
});

test("iPhones and touch Macs (iPadOS) count as size-limited devices", () => {
  assert.equal(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)" }), true);
  assert.equal(isAppleTouchDevice({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 }), true);
  assert.equal(isAppleTouchDevice({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 0 }), false);
  assert.equal(isAppleTouchDevice({ userAgent: "Android", platform: "Linux armv8l", maxTouchPoints: 5 }), false);
});
