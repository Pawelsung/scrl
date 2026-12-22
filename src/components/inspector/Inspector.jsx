import React from "react";
import { BringToFront, Copy, ImagePlus, SendToBack, Trash2, Wand2, X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { Section } from "../ui/Field";
import { InspectorContent } from "./InspectorContent";
import { AlignPad, NudgePad, QuickLayoutActions } from "./TransformControls";
import CanvasSettings from "../panels/CanvasSettings";
import { MOD_KEY, shortcutLabel } from "../../lib/platform.js";

export default function Inspector({
  selectedItem,
  selectedSlot,
  selectionLabel,
  rotation,
  actions,
  updateElement,
  updateSlot,
  onPickPhoto,
  onRetouch = null,
  onClearSelection,
  project,
  setProject,
  showGuides,
  onToggleGuides,
  fontStatus,
  onRetryFonts,
}) {
  const hasSelection = !!selectedItem || !!selectedSlot;

  if (!hasSelection) {
    return (
      <aside className="inspector" aria-label="畫布設定">
        <header className="inspector__head">
          <h2>畫布</h2>
        </header>
        <div className="inspector__scroll">
          <CanvasSettings project={project} setProject={setProject} />
          <div className="panel-body">
            <label className="switch-row">
              <span>拖曳時顯示對齊參考線</span>
              <input type="checkbox" role="switch" checked={showGuides} onChange={onToggleGuides} />
            </label>
            <div className="shortcut-list" aria-label="鍵盤快捷鍵">
              <span><kbd>{MOD_KEY}</kbd><kbd>Z</kbd> 復原</span>
              <span><kbd>{MOD_KEY}</kbd><kbd>D</kbd> 複製</span>
              <span><kbd>←</kbd><kbd>→</kbd> 微調位置</span>
              <span><kbd>Del</kbd> 刪除</span>
              <span><kbd>Tab</kbd> 下一個物件</span>
              <span><kbd>Esc</kbd> 取消選取</span>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className="inspector" aria-label="選取物件設定">
      <header className="inspector__head">
        <div className="inspector__heading">
          <h2>{selectionLabel}</h2>
          <p className="inspector__meta">旋轉 {rotation}°</p>
        </div>
        <IconButton icon={X} label="取消選取（Esc）" tooltipAlign="end" onClick={onClearSelection} />
      </header>

      <div className="inspector__toolbar">
        <IconButton icon={BringToFront} label="上移一層" onClick={actions.onBringForward} />
        <IconButton icon={SendToBack} label="下移一層" onClick={actions.onSendBackward} />
        <IconButton icon={Copy} label={`複製（${shortcutLabel("D")}）`} onClick={actions.onDuplicate} />
        <span className="toolbar-spacer" />
        <IconButton icon={Trash2} label="刪除" variant="danger" tooltipAlign="end" onClick={actions.onRemove} />
      </div>

      <div className="inspector__scroll">
        {(selectedSlot || onRetouch) && (
          <div className="panel-body">
            {selectedSlot && (
              <button type="button" className="btn btn--block" onClick={onPickPhoto}>
                <ImagePlus strokeWidth={1.8} size={18} aria-hidden="true" />
                {selectedSlot.imageSrc ? "更換照片" : "選擇照片放進圖框"}
              </button>
            )}
            {onRetouch && (
              <button type="button" className="btn btn--block" onClick={onRetouch}>
                <Wand2 strokeWidth={1.8} size={18} aria-hidden="true" />
                修這張
              </button>
            )}
          </div>
        )}

        <Section title={actions.isCropSlot ? "調整圖框裡的照片" : "位置與大小"}>
          <NudgePad actions={actions} />
          <QuickLayoutActions actions={actions} />
          <AlignPad actions={actions} />
        </Section>

        <InspectorContent
          selectedItem={selectedItem}
          selectedSlot={selectedSlot}
          updateElement={updateElement}
          updateSlot={updateSlot}
          fontStatus={fontStatus}
          onRetryFonts={onRetryFonts}
        />
      </div>
    </aside>
  );
}
