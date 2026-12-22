// A control that is gone or disabled once it has done its work (刪除, 清除,
// 置頂 at the top) drops keyboard focus to the page. Call this from its
// handler with that control: once the page has redrawn, focus goes to what
// `next()` returns — only if the control held focus and lost it that way.
// Where a click gives a button no focus (Safari), nothing was dropped, so
// nothing moves.
export function keepFocus(control, next) {
  if (!heldFocus(control, document.activeElement)) return;
  requestAnimationFrame(() => {
    if (!lostFocus(control, document.activeElement, document.body)) return;
    const target = next();
    if (!target) return;
    target.focus({ preventScroll: true });
    ignoreHeldKey(target);
  });
}

/** Focus was on `control` or inside it (a selection box holds its ✕). */
export function heldFocus(control, active) {
  return Boolean(control && active && (control === active || control.contains(active)));
}

/**
 * `control` took focus down with it: it left the page or was disabled, and
 * focus is still on it or fell back to the page. Focus that already went
 * somewhere that takes keys is left where it is.
 */
export function lostFocus(control, active, body) {
  if (control.isConnected && !control.disabled) return false;
  return !active || active === body || !active.isConnected || Boolean(active.disabled) || active === control;
}

// The key that pressed the control may still be down. Its repeats would press
// whatever focus has just moved to: they are dropped until the key comes up.
function ignoreHeldKey(target) {
  const stop = () => {
    target.removeEventListener("keydown", onKeyDown, true);
    target.removeEventListener("blur", stop);
    window.removeEventListener("keyup", stop, true);
  };
  const onKeyDown = (event) => {
    if (event.repeat) event.preventDefault();
    else stop();
  };
  target.addEventListener("keydown", onKeyDown, true);
  target.addEventListener("blur", stop);
  window.addEventListener("keyup", stop, true);
}
