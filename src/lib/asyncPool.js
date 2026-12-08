// Runs `worker` over `items` with at most `limit` running at once and returns
// the results in input order. Decoding many large photos at the same time can
// exhaust a phone's memory; this keeps the peak to a couple of images.
export async function mapLimited(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, run));
  return results;
}
