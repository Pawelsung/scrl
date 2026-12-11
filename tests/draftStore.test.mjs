import assert from "node:assert/strict";
import { test } from "node:test";

// A small in-memory stand-in for the parts of IndexedDB the draft store uses.
// `fail` lets a test break the next transaction the way a dropped connection does.
const stores = new Map();
const fail = { nextTransaction: null, requests: false };

function request(run) {
  const req = {};
  queueMicrotask(() => {
    if (fail.requests) {
      req.error = new Error("read failed");
      req.onerror?.();
      return;
    }
    req.result = run();
    req.onsuccess?.();
  });
  return req;
}

function makeDb() {
  return {
    objectStoreNames: { contains: (name) => stores.has(name) },
    createObjectStore(name, options = {}) {
      stores.set(name, { keyPath: options.keyPath, rows: new Map() });
    },
    close() {},
    transaction() {
      if (fail.nextTransaction) {
        const error = fail.nextTransaction;
        fail.nextTransaction = null;
        throw error;
      }
      const tx = {
        objectStore(name) {
          const store = stores.get(name);
          return {
            get: (key) => request(() => store.rows.get(key)),
            getAll: () => request(() => [...store.rows.values()]),
            getAllKeys: () => request(() => [...store.rows.keys()]),
            put: (value, key) => request(() => void store.rows.set(store.keyPath ? value[store.keyPath] : key, value)),
            delete: (key) => request(() => void store.rows.delete(key)),
            clear: () => request(() => void store.rows.clear()),
          };
        },
      };
      setTimeout(() => (fail.requests ? tx.onabort?.() : tx.oncomplete?.()), 0);
      return tx;
    },
  };
}

globalThis.indexedDB = {
  open() {
    const req = {};
    queueMicrotask(() => {
      req.result = makeDb();
      if (!stores.size) req.onupgradeneeded?.();
      req.onsuccess?.();
    });
    return req;
  },
};
globalThis.localStorage = { getItem: () => null, removeItem: () => {} };

const { loadDraft, saveDraft, clearDraft } = await import("../src/lib/draftStore.js");

const photo = (id, src = `src-${id}`) => ({ id, src, width: 10, height: 10 });
const project = (images, extra = {}) => ({ slides: 3, elements: [], images, ...extra });
const assetIds = () => [...stores.get("assets").rows.keys()].sort();

test("a saved draft loads back with its photos", async () => {
  await saveDraft(project([photo("a"), photo("b")], { slides: 5 }));
  const draft = await loadDraft();
  assert.equal(draft.snapshot.slides, 5);
  assert.deepEqual(draft.snapshot.images.map((item) => item.id), ["a", "b"]);
  assert.equal(draft.missingImages, 0);
});

test("removed photos are deleted and kept ones stay", async () => {
  await saveDraft(project([photo("b"), photo("c")]));
  assert.deepEqual(assetIds(), ["b", "c"]);
});

test("a failed load rejects and leaves the stored draft untouched", async () => {
  fail.requests = true;
  await assert.rejects(loadDraft());
  fail.requests = false;
  assert.deepEqual(assetIds(), ["b", "c"]);
  const draft = await loadDraft();
  assert.deepEqual(draft.snapshot.images.map((item) => item.id), ["b", "c"]);
});

test("a photo another tab removed is written again, not skipped", async () => {
  stores.get("assets").rows.delete("b");
  const before = await loadDraft();
  assert.equal(before.missingImages, 1);
  stores.get("assets").rows.delete("c");
  await saveDraft(project([photo("b"), photo("c")]));
  assert.deepEqual(assetIds(), ["b", "c"]);
});

test("a photo another tab added is not wiped by a first save", async () => {
  // The old store cleared every photo whenever its in-memory record was empty.
  await clearDraft();
  await saveDraft(project([photo("x")]));
  stores.get("assets").rows.set("y", photo("y"));
  await saveDraft(project([photo("x"), photo("y")]));
  assert.deepEqual(assetIds(), ["x", "y"]);
});

test("a dropped connection is reopened once", async () => {
  fail.nextTransaction = Object.assign(new Error("closed"), { name: "InvalidStateError" });
  await saveDraft(project([photo("x")]));
  assert.deepEqual(assetIds(), ["x"]);
});

test("a failed save rejects and the next save rewrites every photo", async () => {
  fail.requests = true;
  await assert.rejects(saveDraft(project([photo("x"), photo("z")])));
  fail.requests = false;
  await saveDraft(project([photo("x"), photo("z")]));
  assert.deepEqual(assetIds(), ["x", "z"]);
});

test("a corrupt draft record is reported, not treated as empty", async () => {
  stores.get("drafts").rows.set("current", { savedAt: 1 });
  await assert.rejects(loadDraft(), /corrupt/);
});

test("clearing removes the draft and its photos", async () => {
  await clearDraft();
  assert.equal(await loadDraft(), null);
  assert.deepEqual(assetIds(), []);
});
