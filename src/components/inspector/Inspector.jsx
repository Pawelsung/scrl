import React from "react";
import { BringToFront, Copy, ImagePlus, MousePointerClick, SendToBack, Trash2, Wand2, X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { InspectorContent } from "./InspectorContent";
import { ArrangeControls } from "./TransformControls";
import { keepFocus } from "../ui/keepFocus.js";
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
  fontStatus,
  onRetryFonts,
}) {
  const hasSelection = !!selectedItem || !!selectedSlot;
  // 上移一層 at the top (下移一層 at the bottom) disables itself: focus goes to
  // its neighbour in the row.
  const moveLayer = (move) => (event) => {
    const button = event.currentTarget;
    move();
    keepFocus(button, () => button.parentElement.querySelector("button:not(:disabled)"));
  };

  // The column keeps its place with nothing selected, so the canvas does not
  // resize under the pointer; the canvas settings are in 版面.
  if (!hasSelection) {
    return (
      <aside className="inspector" aria-label="選取物件設定">
        <header className="inspector__head">
          <h2>調整</h2>
        </header>
        <div className="inspector__scroll">
          <div className="empty-state">
            <MousePointerClick strokeWidth={1.8} size={24} aria-hidden="true" />
            <span>點畫布上的照片、文字或貼紙，就能在這裡調整。</span>
          </div>
          <div className="panel-body">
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
        <IconButton icon={BringToFront} label="上移一層" disabled={actions.layerAtTop} onClick={moveLayer(actions.onBringForward)} />
        <IconButton icon={SendToBack} label="下移一層" disabled={actions.layerAtBottom} onClick={moveLayer(actions.onSendBackward)} />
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
              <button type="button" className="btn btn--block" data-retouch-entry onClick={onRetouch}>
                <Wand2 strokeWidth={1.8} size={18} aria-hidden="true" />
                修這張
              </button>
            )}
          </div>
        )}

        <InspectorContent
          selectedItem={selectedItem}
          selectedSlot={selectedSlot}
          updateElement={updateElement}
          updateSlot={updateSlot}
          fontStatus={fontStatus}
          onRetryFonts={onRetryFonts}
        />

        <ArrangeControls actions={actions} />
      </div>
    </aside>
  );
}
