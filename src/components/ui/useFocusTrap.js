import { useEffect, useRef } from "react";

// Open traps, oldest first. Only the newest answers keys: a confirm dialog
// opened from a panel keeps Tab and Escape to itself.
const openTraps = [];

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

// Keeps keyboard focus inside an open dialog, closes it on Escape and returns
// focus to where it was when the dialog closes.
export function useFocusTrap(open, onClose) {
  const containerRef = useRef(null);
  const closeRef = useRef(onClose);
  const returnFocusRef = useRef(null);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const container = containerRef.current;
    // A re-run (StrictMode, or deps changing while open) must not record a
    // control inside the dialog as the place to return to.
    if (!container?.contains(document.activeElement)) returnFocusRef.current = document.activeElement;
    const previousFocus = returnFocusRef.current;
    // A control inside that already took focus as the dialog opened (a text
    // field asked for by a tap) keeps it.
    if (!container?.contains(document.activeElement)) container?.querySelector(FOCUSABLE)?.focus({ preventScroll: true });

    const token = {};
    openTraps.push(token);

    const onKeyDown = (event) => {
      if (openTraps.at(-1) !== token) return;
      // A field that undoes its own edit on Escape (a name being typed) gets it first.
      if (event.key === "Escape" && event.target?.closest?.("[data-escape-reverts]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !container) return;
      const controls = [...container.querySelectorAll(FOCUSABLE)].filter((node) => node.getClientRects().length);
      const first = controls[0];
      const last = controls.at(-1);
      if (!first) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      openTraps.splice(openTraps.indexOf(token), 1);
      requestAnimationFrame(() => {
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      });
    };
  }, [open]);

  return containerRef;
}
