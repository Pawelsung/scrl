import { keepFocus } from "../components/ui/keepFocus.js";

// A deleted text or sticker takes what held focus with it: 刪除 in the panel,
// or its box on the photo (✕, the Delete key). Focus goes to the first of
// what is still on the photo, in the panel's list, or with none left to the
// panel's heading. Never to 加文字 or a sticker tile: one more key there
// would add something nobody asked for.
export function keepFocusAfterRemove(control) {
  keepFocus(control, () => {
    const panel = document.querySelector("[data-overlay-panel]");
    return panel?.querySelector("[data-overlay-list] button") || panel?.closest(".sheet, .side-panel__content")?.querySelector("h2") || null;
  });
}
