import assert from "node:assert/strict";
import { test } from "node:test";
import { mapLimited } from "../src/lib/asyncPool.js";

test("results keep input order and no more than the limit run at once", async () => {
  let running = 0;
  let peak = 0;
  const results = await mapLimited([30, 5, 20, 1, 10], 2, async (ms, index) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, ms));
    running -= 1;
    return index * 10;
  });
  assert.deepEqual(results, [0, 10, 20, 30, 40]);
  assert.equal(peak, 2);
});

test("an empty list and a limit above the list size both work", async () => {
  assert.deepEqual(await mapLimited([], 2, async () => 1), []);
  assert.deepEqual(await mapLimited([1, 2], 9, async (value) => value * 2), [2, 4]);
});
