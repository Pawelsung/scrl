import React from "react";
import { Eraser } from "lucide-react";
import { NumericSlider } from "./NumericSlider";
import { TextControls } from "./TextControls";
import { Segmented } from "../ui/Segmented";
import { ColorField, Section } from "../ui/Field";
import { keepFocus } from "../ui/keepFocus.js";
import { withTextDefaults } from "../../constants/textStyle.js";
import { adjustKey } from "../../lib/imageAdjust.js";

const CROP_RATIOS = [
  { value: "original", label: "原始", ratio: null },
  { value: "1:1", label: "1:1", ratio: 1 },
  { value: "4:5", label: "4:5", ratio: 4 / 5 },
  { value: "3:4", label: "3:4", ratio: 3 / 4 },
  { value: "16:9", label: "16:9", ratio: 16 / 9 },
];

// 調色 now lives in 修圖. A photo toned with the old 照片調整 still shows and
// exports that way; this says so and offers to take it off.
function OldTintNotice({ value, onClear }) {
  if (!adjustKey(value)) return null;
  // 清除 takes this notice away with it: focus goes back to the top of the
  // panel it is in, to the button that heads it (關閉 on a phone's sheet, 取消
  // 選取 in the inspector). A button, never a number box, which would bring
  // up the keyboard; and not the next one down, 移除圖框裡的照片.
  const clear = (event) => {
    const button = event.currentTarget;
    const panel = button.closest(".sheet, .inspector");
    onClear();
    keepFocus(button, () => panel?.querySelector("button:not(:disabled)"));
  };
  return (
    <div className="panel-body">
      <div className="callout callout--warning" role="status">
        <span>這張照片有舊的調色。要再調色，請按「修這張」。</span>
        <button type="button" className="btn btn--small" onClick={clear}>
          <Eraser strokeWidth={1.8} size={14} aria-hidden="true" />
          清除
        </button>
      </div>
    </div>
  );
}

function PhotoCrop({ item, updateElement }) {
  const original = item.sourceAspect || item.width / item.height;
  const current = item.cropOn
    ? CROP_RATIOS.find((option) => option.ratio && Math.abs(option.ratio - item.width / item.height) < 0.01)?.value || "custom"
    : "original";
  const applyRatio = (value) => {
    const option = CROP_RATIOS.find((candidate) => candidate.value === value);
    if (!option) return;
    if (!option.ratio) {
      updateElement({ ...item, cropOn: false, cropZoom: 1, cropX: 0, cropY: 0, height: item.width / original });
      return;
    }
    // Keep the photo about the same size on the canvas when its shape changes.
    const area = item.width * item.height;
    const width = Math.sqrt(area * option.ratio);
    updateElement({
      ...item,
      sourceAspect: original,
      cropOn: true,
      x: item.x + (item.width - width) / 2,
      y: item.y + (item.height - width / option.ratio) / 2,
      width,
      height: width / option.ratio,
    });
  };
  return (
    <Section title="顯示範圍">
      <Segmented label="顯示比例" options={CROP_RATIOS} value={current} onChange={applyRatio} />
      {item.cropOn && (
        <>
          <NumericSlider label="放大" min={1} max={4} step={0.01} value={item.cropZoom || 1}
            onChange={(cropZoom) => updateElement({ ...item, cropZoom })} />
          <NumericSlider label="左右" min={-100} max={100} value={Math.round((item.cropX || 0) * 100)}
            onChange={(next) => updateElement({ ...item, cropX: next / 100 })} />
          <NumericSlider label="上下" min={-100} max={100} value={Math.round((item.cropY || 0) * 100)}
            onChange={(next) => updateElement({ ...item, cropY: next / 100 })} />
          <p className="field-hint">拉動照片的控制點可以自由改變顯示範圍的形狀。</p>
        </>
      )}
    </Section>
  );
}

// Type-specific properties of the current selection.
export function InspectorContent({ selectedItem, selectedSlot, updateElement, updateSlot, fontStatus, onRetryFonts }) {
  if (selectedSlot) {
    return (
      <>
        {selectedSlot.imageSrc && (
          <OldTintNotice value={selectedSlot.imageAdjust} onClear={() => updateSlot({ ...selectedSlot, imageAdjust: null })} />
        )}
        {selectedSlot.imageSrc && (
          <Section title="顯示範圍">
            <NumericSlider
              label="縮放"
              min={1}
              max={3}
              step={0.01}
              value={selectedSlot.imageZoom || 1}
              onChange={(value) => updateSlot({ ...selectedSlot, imageZoom: value })}
            />
            <NumericSlider
              label="左右"
              min={-500}
              max={500}
              value={selectedSlot.imageOffsetX || 0}
              onChange={(value) => updateSlot({ ...selectedSlot, imageOffsetX: value })}
            />
            <NumericSlider
              label="上下"
              min={-500}
              max={500}
              value={selectedSlot.imageOffsetY || 0}
              onChange={(value) => updateSlot({ ...selectedSlot, imageOffsetY: value })}
            />
            <button
              type="button"
              className="btn btn--small btn--block"
              onClick={() =>
                updateSlot({
                  ...selectedSlot,
                  imageSrc: null,
                  imageName: null,
                  imageOffsetX: 0,
                  imageOffsetY: 0,
                  imageZoom: 1,
                  imageRotation: 0,
                })
              }
            >
              移除圖框裡的照片
            </button>
          </Section>
        )}

        <Section title="框線">
          <NumericSlider
            label="圓角"
            min={0}
            max={120}
            value={selectedSlot.radius || 0}
            onChange={(value) => updateSlot({ ...selectedSlot, radius: value })}
          />
          <NumericSlider
            label="框線粗細"
            min={0}
            max={30}
            value={selectedSlot.strokeWidth || 0}
            onChange={(value) => updateSlot({ ...selectedSlot, strokeWidth: value })}
          />
          <ColorField
            label="框線顏色"
            value={selectedSlot.stroke || "#ffffff"}
            onChange={(stroke) => updateSlot({ ...selectedSlot, stroke })}
          />
        </Section>
      </>
    );
  }

  if (selectedItem?.type === "image") {
    return (
      <>
        <OldTintNotice value={selectedItem.adjust} onClear={() => updateElement({ ...selectedItem, adjust: null })} />
        <PhotoCrop item={selectedItem} updateElement={updateElement} />
        <Section title="外觀">
          <NumericSlider
            label="圓角"
            min={0}
            max={120}
            value={selectedItem.radius || 0}
            onChange={(value) => updateElement({ ...selectedItem, radius: value })}
          />
          <NumericSlider
            label="陰影"
            min={0}
            max={40}
            value={selectedItem.shadow || 0}
            onChange={(value) => updateElement({ ...selectedItem, shadow: value })}
          />
          <NumericSlider
            label="不透明度"
            min={0.1}
            max={1}
            step={0.01}
            value={selectedItem.opacity ?? 1}
            onChange={(value) => updateElement({ ...selectedItem, opacity: value })}
          />
          <NumericSlider
            label="框線粗細"
            min={0}
            max={20}
            value={selectedItem.borderWidth || 0}
            onChange={(value) => updateElement({ ...selectedItem, borderWidth: value })}
          />
          <ColorField
            label="框線顏色"
            value={selectedItem.borderColor || "#ffffff"}
            onChange={(borderColor) => updateElement({ ...selectedItem, borderColor })}
          />
        </Section>
      </>
    );
  }

  // A text's or a sticker's panel is already headed with its kind (調整文字 on
  // a phone, 文字 in the inspector), so its settings have no heading of their own.
  if (selectedItem?.type === "text") {
    return (
      <Section>
        <TextControls
          item={withTextDefaults(selectedItem)}
          onChange={(patch) => updateElement({ ...selectedItem, ...patch })}
          fontStatus={fontStatus}
          onRetryFonts={onRetryFonts}
        />
      </Section>
    );
  }

  if (selectedItem?.type === "sticker") {
    return (
      <Section>
        <ColorField
          label="顏色"
          value={selectedItem.fill || "#ffffff"}
          onChange={(fill) => updateElement({ ...selectedItem, fill })}
        />
        <NumericSlider
          label="不透明度"
          min={0.1}
          max={1}
          step={0.01}
          value={selectedItem.opacity ?? 1}
          onChange={(value) => updateElement({ ...selectedItem, opacity: value })}
        />
      </Section>
    );
  }

  return null;
}
