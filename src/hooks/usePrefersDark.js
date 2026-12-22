import { useSyncExternalStore } from "react";

const DARK = "(prefers-color-scheme: dark)";

const subscribe = (notify) => {
  const query = window.matchMedia?.(DARK);
  query?.addEventListener?.("change", notify);
  return () => query?.removeEventListener?.("change", notify);
};

// Whether the page is drawn in its dark scheme (styles.css follows the
// system's setting). For what is painted on a canvas, where the theme's
// variables do not reach.
export function usePrefersDark() {
  return useSyncExternalStore(subscribe, () => Boolean(window.matchMedia?.(DARK).matches), () => false);
}
