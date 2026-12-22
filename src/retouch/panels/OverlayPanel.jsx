import React, { useEffect, useRef } from "react";
import { Trash2, Type } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { TextControls } from "../../components/inspector/TextControls";
import { StickerPackSections } from "../../components/panels/ElementsPanel";
import { ColorField, Section } from "../../components/ui/Field";
import { IconButton } from "../../components/ui/IconButton";
import { keepFocus } from "../../components/ui/keepFocus.js";
import { stickerArt } from "../overlayDraw.js";
import { MAX_OVERLAYS, MAX_TEXT_LENGTH, STICKER_SIZE_MAX, STICKER_SIZE_MIN, TEXT_SIZE_MAX, TEXT_SIZE_MIN, isEchoTap, overlayLabel, presetPatch, removeOverlay, replaceOverlay } from "../overlays.js";

// A text's size is a share of the photo's height; its slider counts in hundredths.
const TEXT_SIZE_RANGE = { min: Math.round(TEXT_SIZE_MIN * 100), max: Math.round(TEXT_SIZE_MAX * 100) };

const Rotation = ({ item, update }) => <NumericSlider label="旋轉" min={-180} max={180} value={item.rotation} onChange={(rotation) => update({ rotation }, "rotation")} />;

// The settings 切圖 has for a text, on a text of the photo: the shared
// controls count the size in hundredths of the photo's height, and a
// ready-made look is fitted to this photo (presetPatch).
function TextSettings({ item, update, remove, baseSize, focus, onFocused, fontStatus, onRetryFonts }) {
  const fieldRef = useRef(null);
  // A text that was just added, or whose hint on the photo was tapped, takes the keyboard.
  useEffect(() => {
    if (!focus) return;
    fieldRef.current?.focus();
    fieldRef.current?.select();
    onFocused();
  }, [focus, onFocused]);

  return (
    <TextControls
      item={{ ...item, fontSize: Math.round(item.size * 100) }}
      onChange={({ fontSize, ...patch }, key) => update(fontSize === undefined ? patch : { ...patch, size: fontSize / 100 }, key)}
      onPreset={(preset) => update(presetPatch(preset.style, baseSize), null)}
      fontSize={TEXT_SIZE_RANGE}
      maxLength={MAX_TEXT_LENGTH}
      contentRef={fieldRef}
      action={<IconButton icon={Trash2} label="刪除" variant="danger" tooltipAlign="end" onClick={remove} />}
      extra={{ label: "旋轉", control: <Rotation item={item} update={update} /> }}
      fontStatus={fontStatus}
      onRetryFonts={onRetryFonts}
    />
  );
}

function StickerControls({ item, update }) {
  return (
    <>
      <ColorField label="顏色" value={item.fill} onChange={(fill) => update({ fill }, "fill")} />
      <NumericSlider label="大小" min={Math.round(STICKER_SIZE_MIN * 100)} max={Math.round(STICKER_SIZE_MAX * 100)} value={Math.round(item.size * 100)} onChange={(value) => update({ size: value / 100 }, "size")} />
      <Rotation item={item} update={update} />
      <NumericSlider label="不透明度" min={0.1} max={1} step={0.01} value={item.opacity} onChange={(opacity) => update({ opacity }, "opacity")} />
    </>
  );
}

/**
 * mode: "text" or "sticker", the tool this panel is for; it shows only that
 * kind. overlays: params.overlays. onChange(overlays, historyKey). onAddText()
 * and onAddSticker(pack, sticker) place a new one in the middle of the view.
 * textBaseSize: the size a new text gets on the photo as it is shown now.
 * compact: the phone's sheet, where a picked text's settings take the room.
 */
export default function OverlayPanel({ mode, overlays, selectedId, onSelect, onChange, onAddText, onAddSticker, textBaseSize, compact = false, focusTextId, onTextFocused, fontStatus, onRetryFonts }) {
  const isText = mode === "text";
  const mine = overlays.filter((item) => item.type === mode);
  const selected = mine.find((item) => item.id === selectedId) || null;
  const full = overlays.length >= MAX_OVERLAYS;
  const update = (patch, field) => onChange(replaceOverlay(overlays, selected.id, patch), field ? `overlay:${selected.id}:${field}` : null);
  const panelRef = useRef(null);
  const removedAtRef = useRef(0);
  // 刪除 goes away with what it deleted: focus moves to the next thing to do
  // here (加文字, or the first control left in the panel).
  const remove = () => {
    removedAtRef.current = performance.now();
    onChange(removeOverlay(overlays, selected.id), null);
    onSelect(null);
    keepFocus(() => panelRef.current?.querySelector("button:not(:disabled)"));
  };
  // The second tap of a double tap on 刪除 lands on whatever moved under the
  // finger: it adds nothing.
  const unlessEcho = (add) => (...args) => {
    if (!isEchoTap(removedAtRef.current, performance.now())) add?.(...args);
  };

  // The panel already carries the tool's name (文字, 貼紙), so the picked
  // one's settings have no heading of their own. 刪除 is the same icon button
  // for both: a text's ends the row of looks, a sticker's keeps to the right
  // above its settings.
  const settings =
    selected &&
    (isText ? (
      <Section>
        <TextSettings item={selected} update={update} remove={remove} baseSize={textBaseSize} focus={focusTextId === selected.id} onFocused={onTextFocused} fontStatus={fontStatus} onRetryFonts={onRetryFonts} />
      </Section>
    ) : (
      <Section action={<IconButton icon={Trash2} label="刪除" variant="danger" tooltipAlign="end" onClick={remove} />}>
        <StickerControls item={selected} update={update} />
      </Section>
    ));
  // On a phone a picked text's settings fill the sheet: the heading and the
  // hint give way, and how to pick one was said before one was picked.
  const brief = compact && Boolean(selected);

  const list = mine.length > 0 && (
    <div className="chip-row" role="group" aria-label={isText ? "照片上的文字" : "照片上的貼紙"}>
      {mine.map((item) => (
        <button key={item.id} type="button" className={`chip ${item.id === selectedId ? "is-active" : ""}`} aria-pressed={item.id === selectedId} onClick={() => onSelect(item.id === selectedId ? null : item.id)}>
          {overlayLabel(item, item.type === "sticker" ? stickerArt(item)?.name : "")}
        </button>
      ))}
    </div>
  );

  const limit = `最多 ${MAX_OVERLAYS} 個文字和貼紙，請先刪除不需要的。`;

  return isText ? (
    <div className="panel-body" ref={panelRef}>
      {settings}
      <Section title={brief ? undefined : "加到照片上"}>
        <button type="button" className="btn btn--block" disabled={full} onClick={unlessEcho(onAddText)}>
          <Type strokeWidth={1.8} size={18} aria-hidden="true" />
          加文字
        </button>
        {(full || !brief) && <p className="field-hint">{full ? limit : "在照片上點一下選取，拖曳移動；拉右下角的圓鈕可以放大、縮小和旋轉。"}</p>}
        {list}
      </Section>
    </div>
  ) : (
    <div className="panel-body" ref={panelRef}>
      {settings}
      <Section title={list ? "照片上的貼紙" : undefined}>
        <p className="field-hint">{full ? limit : "下面的貼紙點一下就會加到照片上。在照片上點一下選取，拖曳移動；拉右下角的圓鈕可以放大、縮小和旋轉。"}</p>
        {list}
      </Section>
      <StickerPackSections onAdd={full ? () => {} : unlessEcho(onAddSticker)} />
    </div>
  );
}
