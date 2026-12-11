import assert from "node:assert/strict";
import { test } from "node:test";

// A small in-memory stand-in for the parts of IndexedDB the project store uses.
// `fail` lets a test break the next transaction the way a dropped connection
// does, or abort every transaction the way a full disk does. An aborted
// transaction leaves the stores as they were, as the real one does.
let stores = new Map();
const fail = { nextTransaction: null, requests: false };

const inRange = (key, range) => !range || (key >= range.lower && key <= range.upper);
const isRange = (value) => !!value && typeof value === "object" && "lower" in value;

globalThis.IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };

function request(run) {
  const req = {};
  queueMicrotask(() => {
    if (fail.requests) {
      req.error = new Error("request failed");
      req.onerror?.();
      return;
    }
    req.result = run();
    req.onsuccess?.();
  });
  return req;
}

const cloneStores = (source) =>
  new Map([...source].map(([name, store]) => [name, { keyPath: store.keyPath, rows: new Map(store.rows) }]));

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
      const before = cloneStores(stores);
      const tx = {
        objectStore(name) {
          const store = stores.get(name);
          if (!store) throw new Error(`No store ${name}`);
          const keysIn = (range) => [...store.rows.keys()].filter((key) => inRange(key, range));
          return {
            get: (key) => request(() => store.rows.get(key)),
            getAll: (range) => request(() => keysIn(range).map((key) => store.rows.get(key))),
            getAllKeys: (range) => request(() => keysIn(range)),
            put: (value, key) => request(() => void store.rows.set(store.keyPath ? value[store.keyPath] : key, value)),
            delete: (key) =>
              request(() => {
                if (isRange(key)) keysIn(key).forEach((item) => store.rows.delete(item));
                else store.rows.delete(key);
              }),
            clear: () => request(() => void store.rows.clear()),
          };
        },
      };
      setTimeout(() => {
        if (fail.requests) {
          stores = before;
          tx.onabort?.();
        } else {
          tx.oncomplete?.();
        }
      }, 0);
      return tx;
    },
  };
}

// Stands in for a browser that still holds the version 1 database.
function seedVersion1(draft, assets) {
  stores = new Map([
    ["assets", { keyPath: "id", rows: new Map(assets.map((asset) => [asset.id, asset])) }],
    ["drafts", { keyPath: undefined, rows: new Map(draft ? [["current", draft]] : []) }],
  ]);
}

globalThis.indexedDB = {
  open() {
    const req = {};
    queueMicrotask(() => {
      req.result = makeDb();
      req.onupgradeneeded?.();
      req.onsuccess?.();
    });
    return req;
  },
};
globalThis.localStorage = { getItem: () => null, removeItem: () => {} };

const photo = (id, src = `src-${id}`) => ({ id, src, width: 10, height: 10 });
const project = (images, extra = {}) => ({ slides: 3, elements: [], images, ...extra });
const rows = (name) => stores.get(name).rows;
const photoKeys = () => [...rows("projectAssets").keys()].sort();

seedVersion1({ savedAt: 1234, snapshot: { slides: 7, elements: [], imageIds: ["a", "b"] } }, [photo("a"), photo("b")]);

const store = await import("../src/lib/projectStore.js");
const {
  loadInitialProject,
  loadProject,
  listProjects,
  saveProject,
  renameProject,
  duplicateProject,
  deleteProject,
  clearAllProjects,
  setCurrentProjectId,
  readProjectsForBackup,
  cleanProjectName,
  DEFAULT_PROJECT_NAME,
} = store;

let firstId;

test("a failed migration leaves the version 1 draft where it was", async () => {
  fail.requests = true;
  await assert.rejects(loadInitialProject());
  fail.requests = false;
  assert.equal(rows("drafts").get("current").snapshot.slides, 7);
  assert.deepEqual([...rows("assets").keys()].sort(), ["a", "b"]);
  assert.equal(stores.get("projects")?.rows.size ?? 0, 0);
});

test("the unmigrated draft can still be downloaded as a backup", async () => {
  const backups = await readProjectsForBackup();
  assert.equal(backups.length, 1);
  assert.deepEqual(backups[0].snapshot.images.map((item) => item.id), ["a", "b"]);
  assert.equal(rows("drafts").size, 1);
});

test("the version 1 draft becomes the first project, photos included", async () => {
  const loaded = await loadInitialProject();
  firstId = loaded.id;
  assert.equal(loaded.name, DEFAULT_PROJECT_NAME);
  assert.equal(loaded.snapshot.slides, 7);
  assert.equal(loaded.savedAt, 1234);
  assert.deepEqual(loaded.snapshot.images, [photo("a"), photo("b")]);
  assert.equal(loaded.missingImages, 0);
  assert.equal(rows("drafts").size, 0);
  assert.equal(rows("assets").size, 0);
  assert.equal(rows("meta").get("currentProjectId"), firstId);
});

test("saving one project never removes another project's photos", async () => {
  await saveProject("second", project([photo("a", "other"), photo("z")]), { name: "第二個" });
  assert.deepEqual(photoKeys(), [`${firstId}/a`, `${firstId}/b`, "second/a", "second/z"].sort());
  // The same photo id in two projects stays two separate photos.
  assert.equal((await loadProject(firstId)).snapshot.images[0].src, "src-a");
  assert.equal((await loadProject("second")).snapshot.images[0].src, "other");
});

test("removed photos are deleted and kept ones stay, within the project", async () => {
  await saveProject("second", project([photo("z")]));
  assert.deepEqual(photoKeys(), [`${firstId}/a`, `${firstId}/b`, "second/z"].sort());
});

test("a save keeps the stored name, creation time and thumbnail", async () => {
  await saveProject("second", project([photo("z")]), { thumb: "data:image/jpeg;base64,AA" });
  const createdAt = rows("projects").get("second").createdAt;
  await saveProject("second", project([photo("z")], { slides: 4 }));
  const record = rows("projects").get("second");
  assert.equal(record.name, "第二個");
  assert.equal(record.thumb, "data:image/jpeg;base64,AA");
  assert.equal(record.createdAt, createdAt);
  assert.equal(record.snapshot.slides, 4);
});

test("projects are listed newest first, without photos", async () => {
  const list = await listProjects();
  assert.deepEqual(list.map((item) => item.id), ["second", firstId]);
  assert.equal(list[0].imageCount, 1);
  assert.equal(list[0].slides, 4);
  assert.equal("snapshot" in list[0], false);
});

test("renaming trims the name and falls back to the default", async () => {
  await renameProject("second", "  夏季   新品  ");
  assert.equal(rows("projects").get("second").name, "夏季 新品");
  await renameProject("second", "   ");
  assert.equal(rows("projects").get("second").name, DEFAULT_PROJECT_NAME);
  assert.equal(cleanProjectName("x".repeat(200)).length, 60);
});

test("a duplicate has its own copies of the photos", async () => {
  const copyId = await duplicateProject(firstId);
  const copy = await loadProject(copyId);
  assert.equal(copy.name, `${DEFAULT_PROJECT_NAME} 複本`);
  assert.deepEqual(copy.snapshot.images.map((item) => item.id), ["a", "b"]);
  await deleteProject(copyId);
  assert.equal(await loadProject(copyId), null);
  assert.equal((await loadProject(firstId)).snapshot.images.length, 2);
  assert.equal(await duplicateProject("missing"), null);
});

test("deleting a project removes only its own photos, and a late save cannot bring it back", async () => {
  await setCurrentProjectId("second");
  await deleteProject("second");
  assert.deepEqual(photoKeys(), [`${firstId}/a`, `${firstId}/b`].sort());
  assert.equal(rows("meta").has("currentProjectId"), false);
  await assert.rejects(saveProject("second", project([photo("z")])), /deleted/);
  assert.equal(rows("projects").has("second"), false);
});

test("with no remembered project the most recently edited one opens", async () => {
  const loaded = await loadInitialProject("gone");
  assert.equal(loaded.id, firstId);
});

test("a failed load rejects and leaves the project untouched", async () => {
  fail.requests = true;
  await assert.rejects(loadProject(firstId));
  fail.requests = false;
  assert.equal((await loadProject(firstId)).snapshot.images.length, 2);
});

test("a photo another tab removed is counted as missing, then written again", async () => {
  rows("projectAssets").delete(`${firstId}/b`);
  assert.equal((await loadProject(firstId)).missingImages, 1);
  await saveProject(firstId, project([photo("a"), photo("b")]));
  assert.deepEqual(photoKeys(), [`${firstId}/a`, `${firstId}/b`].sort());
});

test("a dropped connection is reopened once", async () => {
  fail.nextTransaction = Object.assign(new Error("closed"), { name: "InvalidStateError" });
  await saveProject(firstId, project([photo("a")]));
  assert.deepEqual(photoKeys(), [`${firstId}/a`]);
});

test("a failed save rejects, changes nothing, and the next save rewrites every photo", async () => {
  fail.requests = true;
  await assert.rejects(saveProject(firstId, project([photo("a"), photo("n")])));
  fail.requests = false;
  assert.deepEqual(photoKeys(), [`${firstId}/a`]);
  await saveProject(firstId, project([photo("a"), photo("n")]));
  assert.deepEqual(photoKeys(), [`${firstId}/a`, `${firstId}/n`].sort());
});

test("a corrupt project record is reported, not treated as empty", async () => {
  rows("projects").set("broken", { id: "broken", updatedAt: 1 });
  await assert.rejects(loadProject("broken"), /corrupt/);
  rows("projects").delete("broken");
});

test("every project is offered for backup", async () => {
  await saveProject("third", project([photo("q")]), { name: "第三個" });
  const backups = await readProjectsForBackup();
  assert.deepEqual(backups.map((item) => item.name).sort(), [DEFAULT_PROJECT_NAME, "第三個"].sort());
  assert.deepEqual(backups.find((item) => item.name === "第三個").snapshot.images, [photo("q")]);
});

test("clearing removes every project and photo", async () => {
  await clearAllProjects();
  assert.equal(await loadInitialProject(), null);
  assert.deepEqual(await listProjects(), []);
  assert.deepEqual(photoKeys(), []);
});
