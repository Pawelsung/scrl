import React from "react";
import { useFocusTrap } from "./useFocusTrap";

// Confirms a destructive action. Cancel comes first so it takes the initial
// focus; Escape and the backdrop cancel without side effects.
export default function ConfirmDialog({ request, onCancel }) {
  const ref = useFocusTrap(!!request, onCancel);
  if (!request) return null;

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div ref={ref} className="dialog dialog--confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
        <header className="dialog__head">
          <h2 id="confirm-title">{request.title}</h2>
        </header>
        <div className="dialog__body">
          <p id="confirm-body" className="dialog__text">{request.body}</p>
          <div className="dialog__actions">
            <button type="button" className="btn" onClick={onCancel}>
              {request.cancelLabel || "取消"}
            </button>
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => {
                onCancel();
                request.onConfirm();
              }}
            >
              {request.confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
