import React, { useEffect, useRef } from "react";
import { Trash2, Type } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { FontPicker } from "../../components/inspector/FontPicker";
import { ALIGN_OPTIONS, FONT_STYLE_OPTIONS } from "../../components/inspector/InspectorContent";
import { StickerPackSections } from "../../components/panels/ElementsPanel";
import { ColorField, Field, Section } from "../../components/ui/Field";
import { Segmented } from "../../components/ui/Segmented";
import { stickerArt } from "../overlayDraw.js";
import { MAX_OVERLAYS, MAX_TEXT_LENGTH, MAX_TEXT_STROKE, overlayLabel, removeOverlay, replaceOverlay, sizeLimits } from "../overlays.js";

function Common({ item, update }) {
  const [min, max] = sizeLimits(item.type);
  return (
    <>
      <NumericSlider label="大小" min={Math.round(min * 100)} max={Math.round(max * 100)} value={Math.round(item.size * 100)} onChange={(value) => update({ size: value / 100 }, "size")} />
      <NumericSlider label="旋轉" min={-180} max={180} value={item.rotation} onChange={(rotation) => update({ rotation }, "rotation")} />
    </>
  );
}

function TextControls({ item, update, focus, onFocused, fontStatus, onRetryFonts }) {
  const fieldRef = useRef(null);
  // A text that was just added, or whose hint on the photo was tapped, takes the keyboard.
  useEffect(() => {
    if (!focus) return;
    fieldRef.current?.focus();
    fieldRef.current?.select();
    onFocused();
  }, [focus, onFocused]);

  return (
    <>
      <Field label="內容">
        <textarea ref={fieldRef} rows="2" maxLength={MAX_TEXT_LENGTH} value={item.text} onChange={(e) => update({ text: e.target.value }, "text")} />
      </Field>
      <FontPicker value={item.fontFamily} onChange={(fontFamily) => update({ fontFamily }, null)} fontStatus={fontStatus} onRetryFonts={onRetryFonts} />
      <Common item={item} update={update} />
      <div className="field-pair">
        <Segmented label="字型樣式" options={FONT_STYLE_OPTIONS} value={item.fontStyle} onChange={(fontStyle) => update({ fontStyle }, null)} />
        <Segmented label="對齊" options={ALIGN_OPTIONS} value={item.align} onChange={(align) => update({ align }, null)} />
      </div>
      <ColorField label="文字顏色" value={item.fill} onChange={(fill) => update({ fill }, "fill")} />
      <NumericSlider label="描邊粗細" min={0} max={MAX_TEXT_STROKE} value={item.strokeWidth} onChange={(strokeWidth) => update({ strokeWidth }, "stroke")} />
      {item.strokeWidth > 0 && <ColorField label="描邊顏色" value={item.strokeColor} onChange={(strokeColor) => update({ strokeColor }, "stroke-color")} />}
    </>
  );
}

function StickerControls({ item, update }) {
  return (
    <>
      <ColorField label="顏色" value={item.fill} onChange={(fill) => update({ fill }, "fill")} />
      <Common item={item} update={update} />
      <NumericSlider label="不透明度" min={0.1} max={1} step={0.01} value={item.opacity} onChange={(opacity) => update({ opacity }, "opacity")} />
    </>
  );
}

/**
 * overlays: params.overlays. onChange(overlays, historyKey). onAddText() and
 * onAddSticker(pack, sticker) place a new one in the middle of the view.
 */
export default function OverlayPanel({ overlays, selectedId, onSelect, onChange, onAddText, onAddSticker, focusTextId, onTextFocused, fontStatus, onRetryFonts }) {
  const selected = overlays.find((item) => item.id === selectedId) || null;
  const full = overlays.length >= MAX_OVERLAYS;
  const update = (patch, field) => onChange(replaceOverlay(overlays, selected.id, patch), field ? `overlay:${selected.id}:${field}` : null);
  const remove = () => {
    onChange(removeOverlay(overlays, selected.id), null);
    onSelect(null);
  };

  return (
    <div className="panel-body">
      {selected && (
        <Section
          title={selected.type === "text" ? "文字" : "貼紙"}
          action={(
            <button type="button" className="btn btn--small" onClick={remove}>
              <Trash2 strokeWidth={1.8} size={14} aria-hidden="true" />
              刪除
            </button>
          )}
        >
          {selected.type === "text" ? (
            <TextControls item={selected} update={update} focus={focusTextId === selected.id} onFocused={onTextFocused} fontStatus={fontStatus} onRetryFonts={onRetryFonts} />
          ) : (
            <StickerControls item={selected} update={update} />
          )}
        </Section>
      )}

      <Section title="加到照片上">
        <button type="button" className="btn btn--block" disabled={full} onClick={onAddText}>
          <Type strokeWidth={1.8} size={18} aria-hidden="true" />
          加文字
        </button>
        <p className="field-hint">
          {full
            ? `最多 ${MAX_OVERLAYS} 個，請先刪除不需要的。`
            : "在照片上點一下選取，拖曳移動；拉右下角的圓鈕可以放大、縮小和旋轉。下面的貼紙點一下就會加上去。"}
        </p>
        {overlays.length > 0 && (
          <div className="chip-row" role="group" aria-label="照片上的文字與貼紙">
            {overlays.map((item) => (
              <button key={item.id} type="button" className={`chip ${item.id === selectedId ? "is-active" : ""}`} aria-pressed={item.id === selectedId} onClick={() => onSelect(item.id === selectedId ? null : item.id)}>
                {overlayLabel(item, item.type === "sticker" ? stickerArt(item)?.name : "")}
              </button>
            ))}
          </div>
        )}
      </Section>

      <StickerPackSections onAdd={full ? () => {} : onAddSticker} />
    </div>
  );
}
