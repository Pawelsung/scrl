import assert from "node:assert/strict";
import { test } from "node:test";
import { offerImage, subscribeHandoff, takePendingImages } from "../src/lib/handoff.js";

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
