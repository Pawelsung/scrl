import assert from "node:assert/strict";
import { test } from "node:test";
import { offerImage, pendingImageCount, subscribeHandoff, takePendingImages } from "../src/lib/handoff.js";

const photo = (text) => new Blob([text], { type: "image/jpeg" });

test("offered photos are taken once, in the order they were offered", () => {
  takePendingImages();
  const first = photo("a");
  const second = photo("b");
  offerImage(first, "one.jpg");
  offerImage(second, "two.jpg");

  const taken = takePendingImages();
  assert.deepEqual(taken.map((item) => item.name), ["one.jpg", "two.jpg"]);
  assert.equal(taken[0].blob, first);
  assert.equal(taken[1].blob, second);
  assert.deepEqual(takePendingImages(), []);
});

test("a photo without a name gets a default, and an empty offer is ignored", () => {
  takePendingImages();
  let calls = 0;
  const unsubscribe = subscribeHandoff(() => { calls += 1; });
  offerImage(null, "nothing.jpg");
  offerImage(photo("a"));
  unsubscribe();

  assert.equal(calls, 1);
  assert.deepEqual(takePendingImages().map((item) => item.name), ["retouch.jpg"]);
});

test("listeners hear each offer until they unsubscribe, and can take the photo right away", () => {
  takePendingImages();
  const received = [];
  const unsubscribe = subscribeHandoff(() => received.push(...takePendingImages()));
  offerImage(photo("a"), "a.jpg");
  offerImage(photo("b"), "b.jpg");
  unsubscribe();
  offerImage(photo("c"), "c.jpg");

  assert.deepEqual(received.map((item) => item.name), ["a.jpg", "b.jpg"]);
  assert.deepEqual(takePendingImages().map((item) => item.name), ["c.jpg"]);
});

test("one failing listener does not stop the others or lose the photo", (t) => {
  takePendingImages();
  t.mock.method(console, "error", () => {});
  let heard = 0;
  const stopBroken = subscribeHandoff(() => { throw new Error("boom"); });
  const stopHealthy = subscribeHandoff(() => { heard += 1; });
  offerImage(photo("a"), "a.jpg");
  stopBroken();
  stopHealthy();

  assert.equal(heard, 1);
  assert.equal(takePendingImages().length, 1);
});

// ---- 修這張照片 --------------------------------------------------------------------

import {
  findEditTarget,
  framesSharingPhoto,
  refitFreePhoto,
  requestEdit,
  returnEdit,
  subscribeEditRequests,
  subscribeEditResults,
  takeEditRequest,
  takeEditResults,
} from "../src/lib/handoff.js";

const target = { kind: "slot", id: "s1", projectId: "p1" };

test("an edit request keeps only the newest photo, and is taken once", () => {
  takeEditRequest();
  let heard = 0;
  const stop = subscribeEditRequests(() => { heard += 1; });
  requestEdit({ blob: photo("a"), name: "a.jpg", target });
  requestEdit({ blob: photo("b"), name: "b.jpg", target: { ...target, id: "s2" } });
  stop();

  assert.equal(heard, 2);
  const request = takeEditRequest();
  assert.equal(request.name, "b.jpg");
  assert.equal(request.target.id, "s2");
  assert.equal(takeEditRequest(), null);
});

test("a request without a photo or a place is ignored", () => {
  takeEditRequest();
  requestEdit({ blob: null, target });
  requestEdit({ blob: photo("a") });
  assert.equal(takeEditRequest(), null);
});

test("edited photos come back in order, each with its place, apart from 放進切圖", () => {
  takeEditResults();
  takePendingImages();
  const received = [];
  const stop = subscribeEditResults(() => received.push(...takeEditResults()));
  returnEdit({ blob: photo("a"), name: "a.jpg", target });
  returnEdit({ blob: photo("b"), name: "b.jpg", target: { ...target, id: "s2" } });
  stop();

  assert.deepEqual(received.map((item) => item.target.id), ["s1", "s2"]);
  assert.deepEqual(takePendingImages(), []);
});

test("the place is found only while it still holds a photo in the same work", () => {
  const slots = [{ id: "s1", imageSrc: "data:a" }, { id: "s2", imageSrc: null }];
  const elements = [{ id: "e1", type: "image", src: "data:b" }, { id: "t1", type: "text" }];
  const where = { slots, elements, projectId: "p1" };

  assert.equal(findEditTarget(where, target).item.id, "s1");
  assert.equal(findEditTarget(where, { kind: "element", id: "e1", projectId: "p1" }).kind, "element");
  assert.equal(findEditTarget(where, { ...target, projectId: "p2" }), null, "another work was opened");
  assert.equal(findEditTarget(where, { ...target, id: "s2" }), null, "the frame was emptied");
  assert.equal(findEditTarget(where, { ...target, id: "gone" }), null, "the frame was deleted");
  assert.equal(findEditTarget(where, { kind: "element", id: "t1", projectId: "p1" }), null);
  assert.equal(findEditTarget(where, null), null);
});

test("a swap pair's two frames share the photo; a plain frame is alone", () => {
  const slots = [
    { id: "big", swapGroup: "g1", swapSource: "a", swapLayer: "base", imageSrc: "data:a" },
    { id: "small", swapGroup: "g1", swapSource: "a", swapLayer: "overlay", imageSrc: "data:a" },
    { id: "other", swapGroup: "g1", swapSource: "b", swapLayer: "base", imageSrc: "data:b" },
    { id: "plain", imageSrc: "data:a" },
  ];
  assert.deepEqual(framesSharingPhoto(slots, slots[1]), ["big", "small"]);
  assert.deepEqual(framesSharingPhoto(slots, slots[3]), ["plain"]);
  assert.deepEqual(framesSharingPhoto(slots, null), []);
});

test("a free photo keeps its width and centre when its picture changes shape", () => {
  const item = { x: 100, y: 50, width: 200, height: 100, rotation: 0, sourceAspect: 2 };
  const taller = refitFreePhoto(item, 1);
  assert.equal(taller.width, 200);
  assert.equal(taller.height, 200);
  assert.equal(taller.x, 100);
  assert.equal(taller.y, 0);
  assert.equal(taller.sourceAspect, 1);

  // Turned a quarter: the box grows sideways on the page, about the same centre.
  const turned = refitFreePhoto({ ...item, rotation: 90 }, 1);
  const centre = (box) => {
    const rad = (box.rotation * Math.PI) / 180;
    return [box.x + (box.width / 2) * Math.cos(rad) - (box.height / 2) * Math.sin(rad), box.y + (box.width / 2) * Math.sin(rad) + (box.height / 2) * Math.cos(rad)];
  };
  const [ax, ay] = centre({ ...item, rotation: 90 });
  const [bx, by] = centre(turned);
  assert.ok(Math.abs(ax - bx) < 1e-9 && Math.abs(ay - by) < 1e-9);
});

test("a free photo whose box crops its picture keeps its box", () => {
  const item = { x: 10, y: 20, width: 200, height: 100, cropOn: true, sourceAspect: 2 };
  assert.deepEqual(refitFreePhoto(item, 0.5), { ...item, sourceAspect: 0.5 });
  assert.equal(refitFreePhoto(item, 0), item);
});

test("the number of waiting photos follows the queue, and a listener can read it as each arrives", () => {
  takePendingImages();
  assert.equal(pendingImageCount(), 0);
  const seen = [];
  const unsubscribe = subscribeHandoff(() => seen.push(pendingImageCount()));
  offerImage(photo("a"), "a.jpg");
  offerImage(null, "nothing.jpg");
  offerImage(photo("b"), "b.jpg");
  unsubscribe();

  assert.deepEqual(seen, [1, 2]);
  assert.equal(pendingImageCount(), 2);
  takePendingImages();
  assert.equal(pendingImageCount(), 0);
});
