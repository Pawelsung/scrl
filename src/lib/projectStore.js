// Project persistence in IndexedDB. Each project keeps its own record and its
// own photos, so saving one project can never remove another one's photos.
// Photos are stored once per asset instead of inside the project record, which
// keeps autosaves small.

const DB_NAME = "scrl";
const DB_VERSION = 2;
const PROJECTS = "projects";
// Photo records, keyed `${projectId}/${imageId}` so one key range covers a project.
const PHOTOS = "projectAssets";
const META = "meta";
// Reserved for fonts a user adds themselves; created now so the database
// version does not have to change again for it.
const FONTS = "fonts";
// Version 1 held a single draft in these two stores. They stay in the schema
// so the draft can be moved over in one ordinary transaction (see migrateLegacy).
const LEGACY_ASSETS = "assets";
const LEGACY_DRAFTS = "drafts";
const LEGACY_DRAFT_KEY = "current";
const LEGACY_STORAGE_KEY = "scrl_draft_v1";
const CURRENT_KEY = "currentProjectId";

export const DEFAULT_PROJECT_NAME = "未命名作品";
export const MAX_PROJECT_NAME_LENGTH = 60;

let dbPromise = null;
let migration = null;
// photo key -> src of the record last written, so unchanged photos are skipped.
const writtenAssetSrc = new Map();
// Projects deleted in this tab: a late autosave must not bring one back.
const deletedIds = new Set();

const hasIndexedDb = () => typeof indexedDB !== "undefined";

export function newProjectId() {
  const random = Math.random().toString(36).slice(2, 10);
  return `p${Date.now().toString(36)}${random}`;
}

export function cleanProjectName(name) {
  const text = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, MAX_PROJECT_NAME_LENGTH) : "";
  return text || DEFAULT_PROJECT_NAME;
}

const photoKey = (projectId, imageId) => `${projectId}/${imageId}`;
const photoRange = (projectId) => IDBKeyRange.bound(`${projectId}/`, `${projectId}/￿`);
const toPhotoRecord = (projectId, image) => ({ ...image, key: photoKey(projectId, image.id), projectId });
const fromPhotoRecord = ({ key: _key, projectId: _projectId, ...image }) => image;

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx) {
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new DOMException("Transaction aborted", "AbortError"));
  });
  // A failed request rejects on its own; keep the abort from surfacing as unhandled.
  done.catch(() => {});
  return done;
}

function openDb() {
  if (!hasIndexedDb()) return Promise.reject(new Error("IndexedDB unavailable"));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      // Only creates stores, which cannot half-fail. Moving the version 1 draft
      // happens afterwards in migrateLegacy, where it is all-or-nothing.
      request.onupgradeneeded = () => {
        const db = request.result;
        const ensure = (name, options) => {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, options);
        };
        ensure(LEGACY_ASSETS, { keyPath: "id" });
        ensure(LEGACY_DRAFTS);
        ensure(PROJECTS, { keyPath: "id" });
        ensure(PHOTOS, { keyPath: "key" });
        ensure(META);
        ensure(FONTS, { keyPath: "id" });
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

function readLegacyLocalDraft() {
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

function removeLegacyLocalDraft() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Storage access can throw in private mode; nothing to clean up then.
  }
}

// Ask the browser not to evict projects under storage pressure (Safari is aggressive).
export function requestPersistentStorage() {
  navigator.storage?.persist?.().catch(() => {});
}

// Moves the single draft of version 1 into the project list. One transaction
// copies the draft and its photos and empties the old stores, so a failure
// leaves the old draft exactly where it was and the next launch tries again.
async function migrateLegacy() {
  const movedId = await withDb(async (db) => {
    const tx = db.transaction([LEGACY_DRAFTS, LEGACY_ASSETS, PROJECTS, PHOTOS, META], "readwrite");
    const done = transactionDone(tx);
    const drafts = tx.objectStore(LEGACY_DRAFTS);
    const record = await promisify(drafts.get(LEGACY_DRAFT_KEY));
    if (!record) {
      await done;
      return null;
    }
    if (!record.snapshot || typeof record.snapshot !== "object") {
      // Left in place: a later build may still be able to read it.
      await done;
      throw new Error("Draft record is corrupt");
    }
    const assets = await promisify(tx.objectStore(LEGACY_ASSETS).getAll());
    const id = newProjectId();
    const savedAt = record.savedAt || Date.now();
    const photos = tx.objectStore(PHOTOS);
    for (const asset of assets) photos.put(toPhotoRecord(id, asset));
    tx.objectStore(PROJECTS).put({
      id,
      name: DEFAULT_PROJECT_NAME,
      createdAt: savedAt,
      updatedAt: savedAt,
      thumb: null,
      snapshot: record.snapshot,
    });
    tx.objectStore(META).put(id, CURRENT_KEY);
    drafts.clear();
    tx.objectStore(LEGACY_ASSETS).clear();
    await done;
    return id;
  });
  if (movedId) return;

  // An even older draft lived in localStorage. Bring it in only when nothing
  // else is stored, and keep the old copy until the write has succeeded.
  const legacy = readLegacyLocalDraft();
  if (!legacy) return;
  const existing = await listProjectRecords();
  if (!existing.length) {
    const id = newProjectId();
    await writeProject(id, legacy.snapshot, {});
    await setCurrentProjectId(id);
  }
  removeLegacyLocalDraft();
}

function ensureMigrated() {
  if (!migration) {
    migration = migrateLegacy().catch((error) => {
      migration = null;
      throw error;
    });
  }
  return migration;
}

function listProjectRecords() {
  return withDb((db) => promisify(db.transaction([PROJECTS], "readonly").objectStore(PROJECTS).getAll()));
}

// Every stored project, newest first, without photos.
export async function listProjects() {
  if (!hasIndexedDb()) return [];
  await ensureMigrated();
  const records = await listProjectRecords();
  return records
    .map((record) => ({
      id: record.id,
      name: cleanProjectName(record.name),
      createdAt: record.createdAt || 0,
      updatedAt: record.updatedAt || 0,
      thumb: typeof record.thumb === "string" ? record.thumb : null,
      slides: record.snapshot?.slides ?? null,
      ratioKey: record.snapshot?.ratioKey ?? null,
      imageCount: Array.isArray(record.snapshot?.imageIds) ? record.snapshot.imageIds.length : 0,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

async function readProject(id) {
  const { record, photos } = await withDb(async (db) => {
    const tx = db.transaction([PROJECTS, PHOTOS], "readonly");
    const [record, photos] = await Promise.all([
      promisify(tx.objectStore(PROJECTS).get(id)),
      promisify(tx.objectStore(PHOTOS).getAll(photoRange(id))),
    ]);
    return { record, photos };
  });
  if (!record) return null;
  if (!record.snapshot || typeof record.snapshot !== "object") throw new Error("Project record is corrupt");

  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  photos.forEach((photo) => writtenAssetSrc.set(photo.key, photo.src));
  const { imageIds = [], ...snapshot } = record.snapshot;
  const ids = Array.isArray(imageIds) ? imageIds : [];
  const images = ids.map((imageId) => byId.get(imageId)).filter(Boolean).map(fromPhotoRecord);
  return {
    id: record.id,
    name: cleanProjectName(record.name),
    savedAt: record.updatedAt || null,
    snapshot: { ...snapshot, images },
    // Photos the project refers to that are no longer stored (evicted or removed by another tab).
    missingImages: ids.length - images.length,
  };
}

// Resolves to the stored project, or null when there is none. Rejects when it
// may exist but could not be read: the caller must not autosave over it then.
export async function loadProject(id) {
  if (!hasIndexedDb()) return null;
  await ensureMigrated();
  return readProject(id);
}

// The project to open at launch: the one this tab had open, else the last one
// opened anywhere, else the most recently edited. Null when nothing is stored.
export async function loadInitialProject(preferredId = null) {
  if (!hasIndexedDb()) {
    const legacy = readLegacyLocalDraft();
    return legacy ? { id: newProjectId(), name: DEFAULT_PROJECT_NAME, missingImages: 0, ...legacy } : null;
  }
  await ensureMigrated();
  const candidates = [preferredId, await getCurrentProjectId()].filter(Boolean);
  for (const id of candidates) {
    const project = await readProject(id);
    if (project) return project;
  }
  const [latest] = await listProjects();
  return latest ? readProject(latest.id) : null;
}

export async function getCurrentProjectId() {
  const id = await withDb((db) => promisify(db.transaction([META], "readonly").objectStore(META).get(CURRENT_KEY)));
  return typeof id === "string" ? id : null;
}

export function setCurrentProjectId(id) {
  return withDb(async (db) => {
    const tx = db.transaction([META], "readwrite");
    const done = transactionDone(tx);
    tx.objectStore(META).put(id, CURRENT_KEY);
    await done;
  });
}

let writeQueue = Promise.resolve();

// Writes run one at a time so a failed write cannot interleave with the next one.
function enqueue(work) {
  const run = writeQueue.then(work);
  writeQueue = run.catch(() => {});
  return run;
}

// Saves the project, creating it on first save. `name` and `thumb` are kept
// from the stored record when they are not given.
export function saveProject(id, snapshot, details = {}) {
  return enqueue(async () => {
    await ensureMigrated();
    await writeProject(id, snapshot, details);
  });
}

async function writeProject(id, snapshot, { name, thumb }) {
  if (deletedIds.has(id)) throw new Error("Project was deleted");
  const { images = [], ...rest } = snapshot;
  const currentKeys = new Set(images.map((image) => photoKey(id, image.id)));

  try {
    await withDb(async (db) => {
      const tx = db.transaction([PROJECTS, PHOTOS], "readwrite");
      const done = transactionDone(tx);
      const projects = tx.objectStore(PROJECTS);
      const photos = tx.objectStore(PHOTOS);
      // Compare against what is really stored, never against memory alone: another
      // tab, an eviction or a failed load can all leave the in-memory record wrong.
      const [existing, storedKeys] = await Promise.all([
        promisify(projects.get(id)),
        promisify(photos.getAllKeys(photoRange(id))),
      ]);
      const stored = new Set(storedKeys);

      for (const image of images) {
        const key = photoKey(id, image.id);
        if (stored.has(key) && writtenAssetSrc.get(key) === image.src) continue;
        photos.put(toPhotoRecord(id, image));
      }
      for (const key of stored) {
        if (!currentKeys.has(key)) photos.delete(key);
      }
      const now = Date.now();
      projects.put({
        id,
        name: cleanProjectName(name ?? existing?.name),
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        thumb: thumb !== undefined ? thumb : existing?.thumb ?? null,
        snapshot: { ...rest, imageIds: images.map((image) => image.id) },
      });
      await done;
    });
  } catch (error) {
    // Unknown what reached the database; rewrite every photo next time.
    forgetWritten(id);
    throw error;
  }

  forgetWritten(id);
  images.forEach((image) => writtenAssetSrc.set(photoKey(id, image.id), image.src));
}

function forgetWritten(id) {
  const prefix = `${id}/`;
  for (const key of [...writtenAssetSrc.keys()]) {
    if (key.startsWith(prefix)) writtenAssetSrc.delete(key);
  }
}

export function renameProject(id, name) {
  return enqueue(() =>
    withDb(async (db) => {
      const tx = db.transaction([PROJECTS], "readwrite");
      const done = transactionDone(tx);
      const store = tx.objectStore(PROJECTS);
      const record = await promisify(store.get(id));
      if (record) store.put({ ...record, name: cleanProjectName(name) });
      await done;
    })
  );
}

// Copies a project and its photos. Resolves to the new id, or null when the
// project no longer exists.
export function duplicateProject(id) {
  return enqueue(() =>
    withDb(async (db) => {
      const tx = db.transaction([PROJECTS, PHOTOS], "readwrite");
      const done = transactionDone(tx);
      const projects = tx.objectStore(PROJECTS);
      const photos = tx.objectStore(PHOTOS);
      const [record, stored] = await Promise.all([
        promisify(projects.get(id)),
        promisify(photos.getAll(photoRange(id))),
      ]);
      if (!record) {
        await done;
        return null;
      }
      const copyId = newProjectId();
      const now = Date.now();
      for (const photo of stored) photos.put(toPhotoRecord(copyId, fromPhotoRecord(photo)));
      projects.put({
        ...record,
        id: copyId,
        name: cleanProjectName(`${cleanProjectName(record.name)} 複本`),
        createdAt: now,
        updatedAt: now,
      });
      await done;
      return copyId;
    })
  );
}

// Removes one project and only its own photos.
export function deleteProject(id) {
  deletedIds.add(id);
  return enqueue(async () => {
    await withDb(async (db) => {
      const tx = db.transaction([PROJECTS, PHOTOS, META], "readwrite");
      const done = transactionDone(tx);
      tx.objectStore(PROJECTS).delete(id);
      tx.objectStore(PHOTOS).delete(photoRange(id));
      const meta = tx.objectStore(META);
      if ((await promisify(meta.get(CURRENT_KEY))) === id) meta.delete(CURRENT_KEY);
      await done;
    });
    forgetWritten(id);
  });
}

// Removes every project, including a version 1 draft that was never moved over.
export function clearAllProjects() {
  removeLegacyLocalDraft();
  return enqueue(async () => {
    await withDb(async (db) => {
      const tx = db.transaction([PROJECTS, PHOTOS, META, LEGACY_DRAFTS, LEGACY_ASSETS], "readwrite");
      const done = transactionDone(tx);
      for (const name of [PROJECTS, PHOTOS, META, LEGACY_DRAFTS, LEGACY_ASSETS]) tx.objectStore(name).clear();
      await done;
    });
    writtenAssetSrc.clear();
  });
}

async function readLegacyDraftForBackup() {
  const { record, assets } = await withDb(async (db) => {
    const tx = db.transaction([LEGACY_DRAFTS, LEGACY_ASSETS], "readonly");
    const [record, assets] = await Promise.all([
      promisify(tx.objectStore(LEGACY_DRAFTS).get(LEGACY_DRAFT_KEY)),
      promisify(tx.objectStore(LEGACY_ASSETS).getAll()),
    ]);
    return { record, assets };
  });
  if (!record?.snapshot || typeof record.snapshot !== "object") return null;
  const { imageIds = [], ...snapshot } = record.snapshot;
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return { ...snapshot, images: (Array.isArray(imageIds) ? imageIds : []).map((id) => byId.get(id)).filter(Boolean) };
}

// Every stored project in the same shape as an exported project file, for
// rescue downloads when the editor itself cannot start. Reads without moving
// anything, so it still works when the version 1 draft could not be migrated.
export async function readProjectsForBackup() {
  if (!hasIndexedDb()) {
    const legacy = readLegacyLocalDraft();
    return legacy ? [{ name: DEFAULT_PROJECT_NAME, snapshot: legacy.snapshot }] : [];
  }
  const backups = [];
  const records = await listProjectRecords();
  for (const record of records.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))) {
    try {
      const project = await readProject(record.id);
      if (project) backups.push({ name: project.name, snapshot: project.snapshot });
    } catch (error) {
      console.warn("Project could not be read for backup:", error);
    }
  }
  const legacy = await readLegacyDraftForBackup();
  if (legacy) backups.push({ name: DEFAULT_PROJECT_NAME, snapshot: legacy });
  return backups;
}

// Bytes this site uses and may use, or null when the browser does not say.
export async function estimateStorage() {
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (!estimate || !(estimate.quota > 0)) return null;
    return { usage: estimate.usage || 0, quota: estimate.quota };
  } catch {
    return null;
  }
}
