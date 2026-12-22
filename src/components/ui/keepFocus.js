// A control that is gone or disabled once it has done its work (刪除, 清除,
// 置頂 at the top) drops keyboard focus to the page. Call this from its click
// handler: once the page has redrawn, focus goes to what `next()` returns,
// unless it already sits on something that can take keys.
export function keepFocus(next) {
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected && !active.disabled) return;
    next()?.focus({ preventScroll: true });
  });
}
