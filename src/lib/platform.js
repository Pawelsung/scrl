// Shortcut labels follow the platform: ⌘ on Apple devices, Ctrl elsewhere.
const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");

export const MOD_KEY = isApple ? "⌘" : "Ctrl";

// shortcutLabel("Z") → "⌘Z" or "Ctrl+Z"; shortcutLabel("Z", true) → "⌘⇧Z" or "Ctrl+Shift+Z".
export function shortcutLabel(key, shift = false) {
  return isApple ? `⌘${shift ? "⇧" : ""}${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`;
}
