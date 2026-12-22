import React, { forwardRef, useState } from "react";
import { Check, ChevronDown, CircleAlert, Download, Loader2, Redo2, Undo2 } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { shortcutLabel } from "../../lib/platform.js";
import { DRAFT_LOAD_FAILED, DRAFT_PENDING, DRAFT_SAVE_FAILED, draftStatusText, saveStillFailing } from "../../lib/draftStatus.js";

// state: one of lib/draftStatus.js, or "" while there is nothing to say.
function SaveStatus({ state, onOpenBackup }) {
  // A save that keeps failing is one failure: it is said once, when it
  // starts, and not again for every try that fails after it.
  const [wasFailing, setWasFailing] = useState(false);
  const failing = saveStillFailing(wasFailing, state);
  if (failing !== wasFailing) setWasFailing(failing);
  if (!state) return null;
  const saveFailed = state === DRAFT_SAVE_FAILED;
  const loadFailed = state === DRAFT_LOAD_FAILED;
  const pending = state === DRAFT_PENDING;
  const Icon = saveFailed || loadFailed ? CircleAlert : pending ? Loader2 : Check;
  return (
    <>
      {saveFailed && onOpenBackup ? (
        // A failed save is the one state the user has to act on: a button
        // that leads straight to the works list and its backup.
        <button type="button" className="save-status save-status--action is-error" onClick={onOpenBackup} aria-label="作品儲存失敗，開啟我的作品匯出作品檔">
          <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
          <span className="save-status__text">儲存失敗 · 匯出作品檔</span>
        </button>
      ) : (
        // A work that could not be read is no failed save: it says what
        // happened, and the notice under the bar speaks it and offers 重試.
        <span className={`save-status ${saveFailed || loadFailed ? "is-error" : ""}`} role={loadFailed ? undefined : "status"}>
          <Icon size={14} strokeWidth={1.8} className={pending ? "spin" : ""} aria-hidden="true" />
          <span className="save-status__text">{loadFailed ? draftStatusText(state) : saveFailed ? "儲存失敗" : pending ? "儲存中" : "已儲存"}</span>
        </span>
      )}
      {/* The button is not shown on a phone and says nothing by itself. This
          stays in place from the first failure until a save works, so the
          tries in between are not spoken again. */}
      {failing && <span className="sr-only" role="alert">{draftStatusText(DRAFT_SAVE_FAILED)}</span>}
    </>
  );
}

// The scrl logo: three slides, the middle one in front. Also on the entry screen.
export function BrandMark({ size = 28 }) {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 28 28" width={size} height={size}>
        <rect x="3" y="8.5" width="8" height="11" rx="1.6" fill="currentColor" opacity="0.5" />
        <rect x="17" y="8.5" width="8" height="11" rx="1.6" fill="currentColor" opacity="0.5" />
        <rect x="8.5" y="6" width="11" height="16" rx="2" fill="currentColor" />
      </svg>
    </span>
  );
}

const MODES = [
  { key: "slicer", label: "切圖", href: "#/" },
  { key: "retouch", label: "修圖", href: "#/retouch" },
];

function History({ canUndo, canRedo, onUndo, onRedo }) {
  return (
    <div className="topbar__history">
      <IconButton icon={Undo2} label={`復原（${shortcutLabel("Z")}）`} onClick={onUndo} disabled={!canUndo} />
      <IconButton icon={Redo2} label={`重做（${shortcutLabel("Z", true)}）`} onClick={onRedo} disabled={!canRedo} />
    </div>
  );
}

// One top bar for both modes: works, mode switch, history and output.
// editing ({ onCancel, onApply, applying }): 修這張照片, a photo brought over
// from the slicer — 取消, the title, history and 套用, with no mode switch,
// works or output until it is applied or cancelled.
const TopBar = forwardRef(function TopBar(
  { mode = "slicer", draftState, onOpenWorks, worksOpen = false, canUndo, canRedo, onUndo, onRedo, onExport, isExporting, canExport = true, quiet = false, editing = null },
  worksButtonRef
) {
  if (editing) {
    return (
      <header className="topbar topbar--editing">
        <div className="topbar__brand">
          <button type="button" className="btn" onClick={editing.onCancel} disabled={editing.applying}>
            取消
          </button>
        </div>
        <h1 className="topbar__title" tabIndex={-1}>修這張照片</h1>
        <div className="topbar__actions">
          <History canUndo={canUndo && !editing.applying} canRedo={canRedo && !editing.applying} onUndo={onUndo} onRedo={onRedo} />
          <button type="button" className="btn btn--primary topbar__export" onClick={editing.onApply} disabled={editing.applying || editing.canApply === false}>
            {editing.applying ? <Loader2 strokeWidth={1.8} size={18} className="spin" aria-hidden="true" /> : <Check strokeWidth={1.8} size={18} aria-hidden="true" />}
            {editing.applying ? "正在套用…" : "套用"}
          </button>
        </div>
      </header>
    );
  }

  // On phones the save status folds into the works button: a red dot when a
  // save failed, since 我的作品 is where the backup is.
  const saveFailed = mode === "slicer" && draftState === DRAFT_SAVE_FAILED;
  return (
    <header className="topbar">
      <div className="topbar__brand">
        <button
          ref={worksButtonRef}
          type="button"
          className="topbar__works"
          onClick={onOpenWorks}
          aria-haspopup="dialog"
          aria-expanded={worksOpen}
          aria-label={saveFailed ? "我的作品（作品儲存失敗）" : "我的作品"}
        >
          <BrandMark />
          <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
          {saveFailed && <span className="topbar__works-alert" aria-hidden="true" />}
          <span className="tooltip" aria-hidden="true">我的作品</span>
        </button>
        <h1 className="brand-name">scrl</h1>
        {mode === "slicer" && <SaveStatus state={draftState} onOpenBackup={onOpenWorks} />}
      </div>

      <nav className="segmented topbar__modes" aria-label="模式">
        {MODES.map(({ key, label, href }) => (
          <a key={key} href={href} className={mode === key ? "is-active" : ""} aria-current={mode === key ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>

      <div className="topbar__actions">
        <History canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} />
        <button type="button" className={`btn ${quiet ? "" : "btn--primary"} topbar__export`} onClick={onExport} disabled={isExporting || !canExport}>
          {isExporting ? <Loader2 strokeWidth={1.8} size={18} className="spin" aria-hidden="true" /> : <Download strokeWidth={1.8} size={18} aria-hidden="true" />}
          <span className="topbar__export-label">輸出</span>
        </button>
      </div>
    </header>
  );
});

export default TopBar;
