// Registry of sticker packs. A pack is a separate file under ./packs, fetched
// with a dynamic import() the first time something needs it, so none of the
// artwork is part of the first download. Format: see README.md.
//
// The import() paths must stay string literals so Vite can split each pack
// into its own chunk. Do not import a pack statically from anywhere.

export const STICKER_PACKS = [
  { id: "arrows", name: "箭頭", load: () => import("./packs/arrows.js") },
  { id: "bubbles", name: "對話框", load: () => import("./packs/bubbles.js") },
  { id: "marks", name: "手繪標記", load: () => import("./packs/marks.js") },
  { id: "labels", name: "標籤印章", load: () => import("./packs/labels.js") },
];

const STICKER_ID = /^[a-z0-9-]{1,40}$/;

export const isValidPackId = (value) => typeof value === "string" && STICKER_ID.test(value);
export const isValidStickerId = (value) => typeof value === "string" && STICKER_ID.test(value);

export const getPackInfo = (packId) => STICKER_PACKS.find((pack) => pack.id === packId) || null;

export function findPackSticker(pack, stickerId) {
  if (!pack || !Array.isArray(pack.stickers)) return null;
  return pack.stickers.find((sticker) => sticker.id === stickerId) || null;
}

// --- loading -------------------------------------------------------------

const pending = new Map(); // packId -> Promise<pack>
const loaded = new Map(); // packId -> pack
const listeners = new Set();
let version = 0;

const notify = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};

// Resolves to the pack, or rejects when the pack is unknown or cannot be
// fetched. The result is cached; a failure is forgotten so a retry can work.
export function loadStickerPack(packId) {
  if (loaded.has(packId)) return Promise.resolve(loaded.get(packId));
  if (pending.has(packId)) return pending.get(packId);
  const info = getPackInfo(packId);
  if (!info) return Promise.reject(new Error(`Unknown sticker pack: ${packId}`));
  const promise = info
    .load()
    .then((module) => {
      const pack = module.default;
      if (!pack || !Array.isArray(pack.stickers)) throw new Error(`Invalid sticker pack: ${packId}`);
      loaded.set(packId, pack);
      notify();
      return pack;
    })
    .catch((error) => {
      pending.delete(packId);
      throw error;
    });
  pending.set(packId, promise);
  return promise;
}

// The pack once it has loaded, otherwise undefined. Never starts a download.
export const getLoadedStickerPack = (packId) => loaded.get(packId);

// For useSyncExternalStore: the version changes whenever a pack finishes loading.
export const subscribeStickerPacks = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const getStickerPacksVersion = () => version;

// For export: waits for every pack up to a time limit. Resolves to the ids of
// the packs that are still missing (empty when all are ready).
export async function waitForStickerPacks(packIds, timeoutMs = 15000) {
  const ids = [...new Set(packIds)];
  const missing = new Set();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  const settled = Promise.all(ids.map((id) => loadStickerPack(id).catch(() => missing.add(id))));
  const outcome = await Promise.race([settled, timeout]);
  clearTimeout(timer);
  if (outcome === "timeout") ids.forEach((id) => loaded.has(id) || missing.add(id));
  return [...missing];
}
