// What the slicer knows about the open work's copy in this browser. The top
// bar and 我的作品 both read the state, never the words.
export const DRAFT_SAVED = "saved";
export const DRAFT_PENDING = "pending";
export const DRAFT_SAVE_FAILED = "saveFailed";
export const DRAFT_LOAD_FAILED = "loadFailed";

const TEXT = {
  [DRAFT_SAVED]: "已儲存於此瀏覽器",
  [DRAFT_PENDING]: "尚有變更待儲存",
  [DRAFT_SAVE_FAILED]: "作品儲存失敗，請匯出作品檔",
  // The same words as the notice that offers 重試 and 開新作品.
  [DRAFT_LOAD_FAILED]: "讀不到上次的作品",
};

/** The state in words, or "" while there is nothing to say. */
export function draftStatusText(state) {
  return TEXT[state] || "";
}

/**
 * Whether saving is still failing. A save that fails is tried again after
 * every change, and each try passes through 待儲存 on its way to failing
 * again: that is one failure going on, not a new one each time. Only a save
 * that worked, or another work on the canvas, ends it. `was`: the answer
 * for the state before this one.
 */
export function saveStillFailing(was, state) {
  if (state === DRAFT_SAVE_FAILED) return true;
  return state === DRAFT_PENDING ? Boolean(was) : false;
}
