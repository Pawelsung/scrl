import React, { useState } from "react";
import { BringToFront, Check, Copy, ImagePlus, Move, SendToBack, SlidersHorizontal, Trash2, Wand2 } from "lucide-react";
import { NudgePad } from "../inspector/TransformControls";

function ToolButton({ icon: Icon, label, onClick, danger = false, active = false, pressed }) {
  return (
    <button
      type="button"
      className={`tool-btn ${danger ? "tool-btn--danger" : ""} ${active ? "is-active" : ""}`}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

// Bottom toolbar that follows the selection: creation tools when nothing is
// selected, editing tools for the selected object otherwise.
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
  onClearSelection,
}) {
  // The arrow pad is only needed for fine positioning, so it stays folded
  // away until asked for and the canvas keeps the room.
  const [showNudge, setShowNudge] = useState(false);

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
      {showNudge && !onRetouch && <NudgePad actions={actions} compact />}
      <div className="mobile-toolbar__tools">
        {isSlot && <ToolButton icon={ImagePlus} label={hasSlotPhoto ? "更換照片" : "選擇照片"} onClick={onPickPhoto} />}
        {onRetouch && <ToolButton icon={Wand2} label="修這張" onClick={onRetouch} />}
        <ToolButton icon={SlidersHorizontal} label="調整" onClick={onOpenEdit} />
        {/* A photo's arrow pad sits in 調整 instead, leaving room for 修這張. */}
        {!onRetouch && <ToolButton icon={Move} label="微調" active={showNudge} pressed={showNudge} onClick={() => setShowNudge((value) => !value)} />}
        <ToolButton icon={BringToFront} label="上移一層" onClick={actions.onBringForward} />
        <ToolButton icon={SendToBack} label="下移一層" onClick={actions.onSendBackward} />
        <ToolButton icon={Copy} label="複製" onClick={actions.onDuplicate} />
        <ToolButton icon={Trash2} label="刪除" danger onClick={actions.onRemove} />
      </div>
    </div>
  );
}
