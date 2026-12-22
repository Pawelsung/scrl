import React, { useEffect } from "react";
import { X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { useFocusTrap } from "../ui/useFocusTrap";

// 我的作品 on wide screens: a panel under the works button. Escape, a click
// outside or the close button put it away.
export default function WorksPopover({ open, onClose, anchorRef, children }) {
  const ref = useFocusTrap(open, onClose);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (ref.current?.contains(event.target) || anchorRef?.current?.contains(event.target)) return;
      // A confirm dialog opened from the panel (delete a work) sits outside it.
      if (event.target.closest?.('[role="dialog"], [role="alertdialog"]')) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      // Opened from 修圖, whose button is gone by now: land on this tab's works button.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) anchorRef?.current?.focus({ preventScroll: true });
        });
      });
    };
  }, [open, onClose, anchorRef, ref]);

  if (!open) return null;
  return (
    <div ref={ref} className="works-popover" role="dialog" aria-modal="false" aria-labelledby="works-popover-title">
      <div className="works-popover__head">
        <h2 id="works-popover-title" className="works-popover__title">我的作品</h2>
        <IconButton icon={X} label="關閉" onClick={onClose} />
      </div>
      <div className="works-popover__body">{children}</div>
    </div>
  );
}
