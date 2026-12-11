import React from "react";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { NumericSlider } from "./NumericSlider";
import { Segmented } from "../ui/Segmented";
import { ColorField, Field, Section } from "../ui/Field";
import { FONT_OPTIONS } from "../../constants/editor.js";
import { ADJUST_PRESETS, NEUTRAL_ADJUST, adjustKey, normalizeAdjust } from "../../lib/imageAdjust.js";

// Ready-made looks: one tap sets size, weight, spacing and plate together.
const TEXT_PRESETS = [
  { id: "title", label: "標題", sample: "標題", style: { fontSize: 96, fontStyle: "bold", lineHeight: 1.1, letterSpacing: 0, bgColor: "", strokeWidth: 0 } },
  { id: "subtitle", label: "副標", sample: "副標", style: { fontSize: 56, fontStyle: "normal", lineHeight: 1.25, letterSpacing: 2, bgColor: "", strokeWidth: 0 } },
  { id: "body", label: "內文", sample: "內文", style: { fontSize: 36, fontStyle: "normal", lineHeight: 1.5, letterSpacing: 0, bgColor: "", strokeWidth: 0 } },
  { id: "tag", label: "標籤", sample: "標籤", style: { fontSize: 32, fontStyle: "bold", lineHeight: 1.2, letterSpacing: 6, fill: "#fff8f4", bgColor: "#2b2622", strokeWidth: 0 } },
  { id: "outline", label: "描邊", sample: "描邊", style: { fontSize: 96, fontStyle: "bold", lineHeight: 1.1, letterSpacing: 0, bgColor: "", fill: "#2b2622", strokeColor: "#ffffff", strokeWidth: 10 } },
];

const ON_OFF_OPTIONS = [
  { value: "off", label: "無" },
  { value: "on", label: "有" },
];

const CROP_RATIOS = [
  { value: "original", label: "原始", ratio: null },
  { value: "1:1", label: "1:1", ratio: 1 },
  { value: "4:5", label: "4:5", ratio: 4 / 5 },
  { value: "3:4", label: "3:4", ratio: 3 / 4 },
  { value: "16:9", label: "16:9", ratio: 16 / 9 },
];

function PhotoAdjust({ value, onChange }) {
  const adjust = normalizeAdjust(value);
  const currentKey = adjustKey(adjust);
  const set = (field, next) => onChange({ ...adjust, [field]: next });
  return (
    <Section title="照片調整">
      <div className="chip-row" role="group" aria-label="濾鏡">
        {ADJUST_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`chip ${adjustKey(preset.adjust) === currentKey ? "is-active" : ""}`}
            aria-pressed={adjustKey(preset.adjust) === currentKey}
            onClick={() => onChange({ ...preset.adjust })}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <NumericSlider label="亮度" min={-100} max={100} value={adjust.brightness} onChange={(next) => set("brightness", next)} />
      <NumericSlider label="對比" min={-100} max={100} value={adjust.contrast} onChange={(next) => set("contrast", next)} />
      <NumericSlider label="飽和度" min={-100} max={100} value={adjust.saturation} onChange={(next) => set("saturation", next)} />
      <NumericSlider label="色溫" min={-100} max={100} value={adjust.warmth} onChange={(next) => set("warmth", next)} />
    </Section>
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
    <Section title="裁切">
      <Segmented label="裁切比例" options={CROP_RATIOS} value={current} onChange={applyRatio} />
      {item.cropOn && (
        <>
          <NumericSlider label="放大" min={1} max={4} step={0.01} value={item.cropZoom || 1}
            onChange={(cropZoom) => updateElement({ ...item, cropZoom })} />
          <NumericSlider label="左右" min={-100} max={100} value={Math.round((item.cropX || 0) * 100)}
            onChange={(next) => updateElement({ ...item, cropX: next / 100 })} />
          <NumericSlider label="上下" min={-100} max={100} value={Math.round((item.cropY || 0) * 100)}
            onChange={(next) => updateElement({ ...item, cropY: next / 100 })} />
          <p className="field-hint">拉動照片的控制點可以自由改變裁切形狀。</p>
        </>
      )}
    </Section>
  );
}

const FONT_STYLE_OPTIONS = [
  { value: "normal", label: "一般" },
  { value: "bold", label: "粗體" },
  { value: "italic", label: "斜體" },
];

const ALIGN_OPTIONS = [
  { value: "left", label: "靠左", icon: AlignLeft },
  { value: "center", label: "置中", icon: AlignCenter },
  { value: "right", label: "靠右", icon: AlignRight },
];

// Type-specific properties of the current selection.
export function InspectorContent({ selectedItem, selectedSlot, updateElement, updateSlot }) {
  if (selectedSlot) {
    return (
      <>
        {selectedSlot.imageSrc && (
          <Section title="框內照片">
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
              移除框內照片
            </button>
          </Section>
        )}

        {selectedSlot.imageSrc && (
          <PhotoAdjust
            value={selectedSlot.imageAdjust || NEUTRAL_ADJUST}
            onChange={(imageAdjust) => updateSlot({ ...selectedSlot, imageAdjust })}
          />
        )}

        <Section title="外框">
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
      <PhotoCrop item={selectedItem} updateElement={updateElement} />
      <PhotoAdjust
        value={selectedItem.adjust || NEUTRAL_ADJUST}
        onChange={(adjust) => updateElement({ ...selectedItem, adjust })}
      />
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
          label="邊框粗細"
          min={0}
          max={20}
          value={selectedItem.borderWidth || 0}
          onChange={(value) => updateElement({ ...selectedItem, borderWidth: value })}
        />
        <ColorField
          label="邊框顏色"
          value={selectedItem.borderColor || "#ffffff"}
          onChange={(borderColor) => updateElement({ ...selectedItem, borderColor })}
        />
      </Section>
      </>
    );
  }

  if (selectedItem?.type === "text") {
    return (
      <Section title="文字">
        <div className="chip-row" role="group" aria-label="文字樣式">
          {TEXT_PRESETS.map((preset) => (
            <button key={preset.id} type="button" className="chip" onClick={() => updateElement({ ...selectedItem, ...preset.style })}>
              {preset.label}
            </button>
          ))}
        </div>
        <Field label="內容">
          <textarea
            rows="3"
            value={selectedItem.text}
            onChange={(e) => updateElement({ ...selectedItem, text: e.target.value })}
          />
        </Field>
        <Field label="字體">
          <select
            value={selectedItem.fontFamily || "Inter, system-ui, sans-serif"}
            onChange={(e) => updateElement({ ...selectedItem, fontFamily: e.target.value })}
          >
            {FONT_OPTIONS.map((font) => (
              <option key={font.label} value={font.value}>
                {font.label}
              </option>
            ))}
          </select>
        </Field>
        <NumericSlider
          label="字級"
          min={16}
          max={180}
          value={selectedItem.fontSize}
          onChange={(value) => updateElement({ ...selectedItem, fontSize: value })}
        />
        <div className="field-pair">
          <Segmented
            label="字型樣式"
            options={FONT_STYLE_OPTIONS}
            value={selectedItem.fontStyle || "normal"}
            onChange={(fontStyle) => updateElement({ ...selectedItem, fontStyle })}
          />
          <Segmented
            label="對齊"
            options={ALIGN_OPTIONS}
            value={selectedItem.align || "left"}
            onChange={(align) => updateElement({ ...selectedItem, align })}
          />
        </div>
        <ColorField
          label="文字顏色"
          value={selectedItem.fill || "#111111"}
          onChange={(fill) => updateElement({ ...selectedItem, fill })}
        />
        <NumericSlider
          label="行距"
          min={0.8}
          max={2.4}
          step={0.05}
          value={selectedItem.lineHeight || 1}
          onChange={(lineHeight) => updateElement({ ...selectedItem, lineHeight })}
        />
        <NumericSlider
          label="字距"
          min={-4}
          max={40}
          value={selectedItem.letterSpacing || 0}
          onChange={(letterSpacing) => updateElement({ ...selectedItem, letterSpacing })}
        />
        <Segmented
          label="文字底色"
          options={ON_OFF_OPTIONS.map((option) => ({ ...option, label: `底色：${option.label}` }))}
          value={selectedItem.bgColor ? "on" : "off"}
          onChange={(mode) => updateElement({ ...selectedItem, bgColor: mode === "on" ? selectedItem.bgColor || "#2b2622" : "" })}
        />
        {selectedItem.bgColor && (
          <ColorField
            label="底色"
            value={selectedItem.bgColor}
            onChange={(bgColor) => updateElement({ ...selectedItem, bgColor })}
          />
        )}
        <NumericSlider
          label="描邊粗細"
          min={0}
          max={24}
          value={selectedItem.strokeWidth || 0}
          onChange={(strokeWidth) => updateElement({ ...selectedItem, strokeWidth })}
        />
        {(selectedItem.strokeWidth || 0) > 0 && (
          <ColorField
            label="描邊顏色"
            value={selectedItem.strokeColor || "#ffffff"}
            onChange={(strokeColor) => updateElement({ ...selectedItem, strokeColor })}
          />
        )}
      </Section>
    );
  }

  if (selectedItem?.type === "sticker") {
    return (
      <Section title="貼紙">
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
