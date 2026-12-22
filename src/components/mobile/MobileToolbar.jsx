import React from "react";
import { Check, Copy, ImagePlus, Move, SlidersHorizontal, Trash2, Wand2 } from "lucide-react";

function ToolButton({ icon: Icon, label, onClick, danger = false, active = false, pressed, ...rest }) {
  return (
    <button
      type="button"
      className={`tool-btn ${danger ? "tool-btn--danger" : ""} ${active ? "is-active" : ""}`}
      aria-pressed={pressed}
      onClick={onClick}
      {...rest}
    >
      <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

// Bottom toolbar that follows the selection: the four panels when nothing is
// selected, at most six tools for the selected object otherwise —
// 更換照片｜修這張｜調整｜排列｜複製｜刪除 for a photo.
export default function MobileToolbar({
  tools,
  activeTool,
  onOpenTool,
  selectionLabel,
  isText,
  isSlot,
  hasSlotPhoto,
  actions,
  onPickPhoto,
  onRetouch = null,
  onOpenEdit,
  onOpenArrange,
  openSheet = null,
  onClearSelection,
}) {
  if (!selectionLabel) {
    return (
      <nav className="mobile-toolbar" aria-label="工具">
        <div className="mobile-toolbar__tools">
          {tools.map(({ key, label, icon }) => (
            <ToolButton key={key} icon={icon} label={label} active={activeTool === key} onClick={() => onOpenTool(key)} />
          ))}
        </div>
      </nav>
    );
  }

  return (
    <div className="mobile-toolbar mobile-toolbar--selection" role="region" aria-label="編輯選取物件">
      <div className="mobile-toolbar__selection">
        <span className="selection-chip">
          <span className="selection-chip__dot" aria-hidden="true" />
          {selectionLabel}
        </span>
        <span className="mobile-toolbar__hint">{isText ? "拖曳移動，點調整修改文字" : actions.isCropSlot ? "雙指可調整圖框裡的照片" : "雙指可縮放、旋轉"}</span>
        <button type="button" className="btn btn--small" onClick={onClearSelection}>
          <Check strokeWidth={1.8} size={14} aria-hidden="true" />
          完成
        </button>
      </div>
      <div className="mobile-toolbar__tools">
        {isSlot && <ToolButton icon={ImagePlus} label={hasSlotPhoto ? "更換照片" : "選擇照片"} onClick={onPickPhoto} />}
        {onRetouch && <ToolButton icon={Wand2} label="修這張" data-retouch-entry onClick={onRetouch} />}
        <ToolButton icon={SlidersHorizontal} label="調整" active={openSheet === "edit"} onClick={onOpenEdit} />
        <ToolButton icon={Move} label="排列" active={openSheet === "arrange"} onClick={onOpenArrange} />
        <ToolButton icon={Copy} label="複製" onClick={actions.onDuplicate} />
        <ToolButton icon={Trash2} label="刪除" danger onClick={actions.onRemove} />
      </div>
    </div>
  );
}
