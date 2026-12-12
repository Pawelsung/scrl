import { useEffect, useSyncExternalStore } from "react";
import { getLoadedStickerPack, getStickerPacksVersion, loadStickerPack, subscribeStickerPacks } from "./index.js";

// The pack once it is loaded (undefined before that). Starts the download on
// first use and re-renders the caller when it arrives.
export function useStickerPack(packId) {
  useSyncExternalStore(subscribeStickerPacks, getStickerPacksVersion);
  const pack = packId ? getLoadedStickerPack(packId) : undefined;
  useEffect(() => {
    if (packId && !pack) loadStickerPack(packId).catch(() => {});
  }, [packId, pack]);
  return pack;
}

// Re-renders the caller whenever any pack finishes loading.
export function useStickerPacksVersion() {
  return useSyncExternalStore(subscribeStickerPacks, getStickerPacksVersion);
}
