import React from "react";
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, ArrowUpToLine, Columns2, Crop, Minus, Plus, RotateCw } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { Section } from "../ui/Field";
import { keepFocus } from "../ui/keepFocus.js";

// Position, size and quick-layout buttons. For a filled frame these move the
// photo inside the frame instead of the frame itself.
export function NudgePad({ actions }) {
  const crop = actions.isCropSlot;
  return (
    <div className="nudge-pad">
      <IconButton icon={Minus} label={crop ? "照片縮小" : "縮小"} onClick={crop ? actions.onCropZoomOut : actions.onScaleDown} />
      <IconButton icon={ArrowLeft} label="往左" onClick={crop ? actions.onCropLeft : actions.onNudgeLeft} />
      <IconButton icon={ArrowUp} label="往上" onClick={crop ? actions.onCropUp : actions.onNudgeUp} />
      <IconButton icon={ArrowDown} label="往下" onClick={crop ? actions.onCropDown : actions.onNudgeDown} />
      <IconButton icon={ArrowRight} label="往右" onClick={crop ? actions.onCropRight : actions.onNudgeRight} />
      <IconButton icon={Plus} label={crop ? "照片放大" : "放大"} onClick={crop ? actions.onCropZoomIn : actions.onScaleUp} />
    </div>
  );
}

export function QuickLayoutActions({ actions }) {
  return (
    <div className="quick-actions">
      <IconButton icon={RotateCw} label={actions.rotateLabel} showLabel onClick={actions.onRotate90} />
      <IconButton icon={Crop} label={actions.fitLabel} showLabel onClick={actions.onFit45} />
      <IconButton icon={Columns2} label={actions.spanLabel} showLabel onClick={actions.onSpanTwoSlides} />
    </div>
  );
}

// Lines the selection up with the slide it sits on.
export function AlignPad({ actions }) {
  if (!actions.onAlign) return null;
  return (
    <div className="align-pad" role="group" aria-label="對齊這一張">
      <IconButton icon={AlignStartVertical} label="靠左" onClick={() => actions.onAlign("left")} />
      <IconButton icon={AlignCenterVertical} label="水平置中" onClick={() => actions.onAlign("center")} />
      <IconButton icon={AlignEndVertical} label="靠右" onClick={() => actions.onAlign("right")} />
      <IconButton icon={AlignStartHorizontal} label="靠上" onClick={() => actions.onAlign("top")} />
      <IconButton icon={AlignCenterHorizontal} label="垂直置中" onClick={() => actions.onAlign("middle")} />
      <IconButton icon={AlignEndHorizontal} label="靠下" onClick={() => actions.onAlign("bottom")} />
    </div>
  );
}

// 置頂、上移一層、下移一層、置底: the layer order, as the 圖層 panel and the
// 排列 drawer both offer it.
export function LayerMoves({ onMove, disabled = false, atTop = false, atBottom = false }) {
  // A move to the top or bottom disables the button that made it: focus goes
  // to one of the group that can still be pressed.
  const move = (direction) => (event) => {
    const button = event.currentTarget;
    onMove(direction);
    keepFocus(button, () => button.parentElement.querySelector("button:not(:disabled)"));
  };
  return (
    <div className="layer-moves">
      <IconButton icon={ArrowUpToLine} label="置頂" showLabel disabled={disabled || atTop} onClick={move("front")} />
      <IconButton icon={ArrowUp} label="上移一層" showLabel disabled={disabled || atTop} onClick={move("up")} />
      <IconButton icon={ArrowDown} label="下移一層" showLabel disabled={disabled || atBottom} onClick={move("down")} />
      <IconButton icon={ArrowDownToLine} label="置底" showLabel disabled={disabled || atBottom} onClick={move("back")} />
    </div>
  );
}

// 排列: where the selection sits — position and size, lining up with the
// slide, layer order and the quick layouts. The 排列 drawer on phones; under
// 調整 in the desktop inspector.
export function ArrangeControls({ actions }) {
  return (
    <div className="panel-body">
      <Section title={actions.isCropSlot ? "調整圖框裡的照片" : "位置與大小"}>
        <NudgePad actions={actions} />
      </Section>
      {actions.onAlign && (
        <Section title="對齊這一張">
          <AlignPad actions={actions} />
        </Section>
      )}
      <Section title="圖層順序">
        <LayerMoves onMove={actions.onMoveLayer} atTop={actions.layerAtTop} atBottom={actions.layerAtBottom} />
      </Section>
      <Section title="快速排版">
        <QuickLayoutActions actions={actions} />
      </Section>
    </div>
  );
}
