import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { useFocusTrap } from "../ui/useFocusTrap";

const CLOSE_DRAG_DISTANCE = 90;

// Bottom sheet for every mobile panel. Drag the header down or tap outside to close.
// `float` is what the caller draws with the sheet but outside its scrolling
// body: the retouch page's compare button, which rides on the sheet's top
// edge, and its bottom bar, which ends the sheet. They belong to the dialog,
// so focus and screen readers reach them while the sheet is open. They come
// last in the tab order.
export default function MobileSheet({ open, title, onClose, peek = false, closeLabel = "關閉", float = null, children }) {
  const ref = useFocusTrap(open, onClose);
  const dragStartRef = useRef(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    if (!open) return undefined;
    const viewport = window.visualViewport;
    const update = () => setKeyboardInset(viewport
      ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      : 0);
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
    };
  }, [open]);

  const onTouchStart = (e) => {
    dragStartRef.current = e.touches[0].clientY;
  };
  const onTouchMove = (e) => {
    if (dragStartRef.current === null) return;
    setDragOffset(Math.max(0, e.touches[0].clientY - dragStartRef.current));
  };
  const onTouchEnd = () => {
    if (dragOffset > CLOSE_DRAG_DISTANCE) onClose();
    dragStartRef.current = null;
    setDragOffset(0);
  };

  return (
    <>
      <div className={`sheet-backdrop ${open ? "is-open" : ""} ${peek ? "sheet-backdrop--clear" : ""}`} onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        className={`sheet ${open ? "is-open" : ""} ${peek ? "sheet--peek" : ""}`}
        style={{
          "--sheet-keyboard-inset": `${keyboardInset}px`,
          ...(dragOffset ? { transform: `translateY(${dragOffset}px)`, transition: "none" } : {}),
        }}
        role="dialog"
        aria-modal={open ? "true" : undefined}
        aria-hidden={!open}
        inert={open ? undefined : ""}
        aria-label={title}
      >
        <header className="sheet__head" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={() => { dragStartRef.current = null; setDragOffset(0); }}>
          <span className="sheet__handle" aria-hidden="true" />
          <h2 tabIndex={-1}>{title}</h2>
          {closeLabel === "關閉" ? <IconButton icon={X} label={closeLabel} tooltipAlign="end" onClick={onClose} /> : (
            <button type="button" className="btn btn--small" onClick={onClose}>{closeLabel}</button>
          )}
        </header>
        <div className="sheet__body">{open ? children : null}</div>
        {open ? float : null}
      </div>
    </>
  );
}
