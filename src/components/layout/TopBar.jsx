import React from "react";
import { Check, CircleAlert, Download, Loader2, Redo2, Undo2, Wand2 } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { shortcutLabel } from "../../lib/platform.js";

function SaveStatus({ status, onOpenBackup }) {
  if (!status) return null;
  const failed = status.includes("失敗");
  const pending = status.includes("待儲存");
  const Icon = failed ? CircleAlert : pending ? Loader2 : Check;
  // A failed save is the one state the user has to act on: make it a button
  // that leads straight to the project backup.
  if (failed && onOpenBackup) {
    return (
      <button type="button" className="save-status save-status--action is-error" onClick={onOpenBackup} aria-label="作品儲存失敗，開啟檔案面板匯出作品檔">
        <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
        <span className="save-status__text">儲存失敗 · 匯出作品檔</span>
      </button>
    );
  }
  return (
    <span className={`save-status ${failed ? "is-error" : ""}`} role="status">
      <Icon size={14} strokeWidth={1.8} className={pending ? "spin" : ""} aria-hidden="true" />
      <span className="save-status__text">{failed ? "儲存失敗" : pending ? "儲存中" : "已儲存"}</span>
    </span>
  );
}

export default function TopBar({ draftStatus, onOpenBackup, canUndo, canRedo, onUndo, onRedo, onExport, isExporting, canExport = true, quiet = false }) {
  return (
    <header className="topbar">
      <div className="topbar__brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 28 28" width="28" height="28">
            <rect x="3" y="8.5" width="8" height="11" rx="1.6" fill="currentColor" opacity="0.5" />
            <rect x="17" y="8.5" width="8" height="11" rx="1.6" fill="currentColor" opacity="0.5" />
            <rect x="8.5" y="6" width="11" height="16" rx="2" fill="currentColor" />
          </svg>
        </span>
        <h1 className="brand-name">scrl</h1>
        <SaveStatus status={draftStatus} onOpenBackup={onOpenBackup} />
      </div>

      <div className="topbar__history">
        <IconButton icon={Undo2} label={`復原（${shortcutLabel("Z")}）`} onClick={onUndo} disabled={!canUndo} />
        <IconButton icon={Redo2} label={`重做（${shortcutLabel("Z", true)}）`} onClick={onRedo} disabled={!canRedo} />
      </div>

      <div className="topbar__actions">
        <a className="icon-btn icon-btn--ghost icon-btn--labeled" href="#/retouch">
          <Wand2 size={18} strokeWidth={1.8} aria-hidden="true" />
          <span className="topbar__nav-text">修圖</span>
        </a>
        <button type="button" className={`btn ${quiet ? "" : "btn--primary"} topbar__export`} onClick={onExport} disabled={isExporting || !canExport}>
          {isExporting ? <Loader2 strokeWidth={1.8} size={18} className="spin" aria-hidden="true" /> : <Download strokeWidth={1.8} size={18} aria-hidden="true" />}
          輸出
        </button>
      </div>
    </header>
  );
}
