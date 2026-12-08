// Draft persistence in IndexedDB. Photos are stored once per asset instead of
// being re-serialised into a single localStorage string on every autosave,
// which used to overflow the ~5MB localStorage quota after a few photos.

const DB_NAME = "scrl";
const DB_VERSION = 1;
const ASSETS = "assets";
const DRAFTS = "drafts";
const DRAFT_KEY = "current";
const LEGACY_STORAGE_KEY = "scrl_draft_v1";

let dbPromise = null;
// id -> src of the asset record last written, so unchanged photos are skipped.
const writtenAssetSrc = new Map();

const hasIndexedDb = () => typeof indexedDB !== "undefined";

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new DOMException("Transaction aborted", "AbortError"));
  });
}

function openDb() {
  if (!hasIndexedDb()) return Promise.reject(new Error("IndexedDB unavailable"));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ASSETS)) db.createObjectStore(ASSETS, { keyPath: "id" });
        if (!db.objectStoreNames.contains(DRAFTS)) db.createObjectStore(DRAFTS);
      };
      request.onsuccess = () => {
        const db = request.result;
        // Let another tab upgrade or delete the database instead of blocking it.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        // The browser can drop the connection (iOS does after backgrounding); reopen on next use.
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      // Another tab holds an older version open; fail instead of waiting forever.
      request.onblocked = () => reject(new Error("IndexedDB open blocked by another tab"));
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

// Runs `work(db)`, reopening the database once if the cached connection has died.
async function withDb(work) {
  const db = await openDb();
  try {
    return await work(db);
  } catch (error) {
    if (error?.name !== "InvalidStateError") throw error;
    dbPromise = null;
    return work(await openDb());
  }
}

function readLegacyDraft() {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return { savedAt: parsed.savedAt || null, snapshot: parsed.snapshot || parsed };
  } catch {
    return null;
  }
}

function removeLegacyDraft() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Storage access can throw in private mode; nothing to clean up then.
  }
}

// Ask the browser not to evict drafts under storage pressure (Safari is aggressive).
export function requestPersistentStorage() {
  navigator.storage?.persist?.().catch(() => {});
}

// Resolves to the stored draft, or null when there is none. Rejects when a draft
// may exist but could not be read: the caller must not autosave over it then.
export async function loadDraft() {
  if (!hasIndexedDb()) return readLegacyDraft();

  let stored;
  try {
    stored = await withDb(async (db) => {
      const tx = db.transaction([ASSETS, DRAFTS], "readonly");
      const [record, assets] = await Promise.all([
        promisify(tx.objectStore(DRAFTS).get(DRAFT_KEY)),
        promisify(tx.objectStore(ASSETS).getAll()),
      ]);
      return { record, assets };
    });
  } catch (error) {
    // A draft from before IndexedDB is still readable without the database.
    const legacy = readLegacyDraft();
    if (legacy) return legacy;
    throw error;
  }

  const { record, assets } = stored;
  if (!record) {
    const legacy = readLegacyDraft();
    if (legacy) {
      try {
        await saveDraft(legacy.snapshot);
        removeLegacyDraft();
      } catch (error) {
        // Keep the old copy until a later save succeeds.
        console.warn("Legacy draft migration failed:", error);
      }
    }
    return legacy;
  }

  if (!record.snapshot || typeof record.snapshot !== "object") throw new Error("Draft record is corrupt");

  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  writtenAssetSrc.clear();
  assets.forEach((asset) => writtenAssetSrc.set(asset.id, asset.src));
  const { imageIds = [], ...snapshot } = record.snapshot;
  const images = (Array.isArray(imageIds) ? imageIds : []).map((id) => byId.get(id)).filter(Boolean);
  return {
    savedAt: record.savedAt,
    snapshot: { ...snapshot, images },
    // Photos the draft refers to that are no longer stored (evicted or removed by another tab).
    missingImages: (Array.isArray(imageIds) ? imageIds.length : 0) - images.length,
  };
}

let saveQueue = Promise.resolve();

// Saves run one at a time so a failed write cannot interleave with the next one.
export function saveDraft(snapshot) {
  const run = saveQueue.then(() => writeDraft(snapshot));
  saveQueue = run.catch(() => {});
  return run;
}

async function writeDraft(snapshot) {
  const { images = [], ...rest } = snapshot;
  const currentIds = new Set(images.map((image) => image.id));

  try {
    await withDb(async (db) => {
      const tx = db.transaction([ASSETS, DRAFTS], "readwrite");
      const done = transactionDone(tx);
      // A failed request rejects on its own; keep the abort from surfacing as unhandled.
      done.catch(() => {});
      const assetStore = tx.objectStore(ASSETS);
      // Compare against what is really stored, never against memory alone: another
      // tab, an eviction or a failed load can all leave the in-memory record wrong.
      const storedIds = new Set(await promisify(assetStore.getAllKeys()));

      for (const image of images) {
        if (storedIds.has(image.id) && writtenAssetSrc.get(image.id) === image.src) continue;
        assetStore.put(image);
      }
      for (const id of storedIds) {
        if (!currentIds.has(id)) assetStore.delete(id);
      }
      tx.objectStore(DRAFTS).put(
        { savedAt: Date.now(), snapshot: { ...rest, imageIds: images.map((image) => image.id) } },
        DRAFT_KEY
      );
      await done;
    });
  } catch (error) {
    // Unknown what reached the database; rewrite every photo next time.
    writtenAssetSrc.clear();
    throw error;
  }

  writtenAssetSrc.clear();
  images.forEach((image) => writtenAssetSrc.set(image.id, image.src));
}

export async function clearDraft() {
  removeLegacyDraft();
  writtenAssetSrc.clear();
  await withDb(async (db) => {
    const tx = db.transaction([ASSETS, DRAFTS], "readwrite");
    const done = transactionDone(tx);
    tx.objectStore(ASSETS).clear();
    tx.objectStore(DRAFTS).clear();
    await done;
  });
}

// The stored draft in the same shape as an exported project file, for rescue
// downloads when the editor itself cannot start.
export async function readDraftForBackup() {
  const draft = await loadDraft();
  return draft?.snapshot || null;
}
