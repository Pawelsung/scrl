import React, { useId, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, ChevronDown } from "lucide-react";
import { NumericSlider } from "./NumericSlider";
import { FontPicker } from "./FontPicker";
import { ColorField, Field } from "../ui/Field";
import { Segmented } from "../ui/Segmented";
import { TEXT_FONT_SIZE, TEXT_LETTER_SPACING, TEXT_LINE_HEIGHT_RANGE, TEXT_PLATE_COLOR, TEXT_PRESETS, TEXT_STROKE_WIDTH } from "../../constants/textStyle.js";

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

const PLATE_OPTIONS = [
  { value: "off", label: "底色：無" },
  { value: "on", label: "底色：有" },
];

// What 更多 holds, named on its row. 底色 and 描邊 can be on or off: the row
// marks the ones that are on, so a folded 更多 still says what the text has.
const MORE_NAMES = [
  { label: "行距" },
  { label: "字距" },
  { label: "底色", isOn: (item) => Boolean(item.bgColor) },
  { label: "描邊", isOn: (item) => item.strokeWidth > 0 },
];

// 更多 stays the way it was left, from one text to the next and across 切圖 and 修圖.
const remembered = { more: false };

/**
 * The settings of one text, the same in 切圖 and 修圖: looks, words, font,
 * size, weight, alignment and colour, then 更多 with the ones used less often
 * (line pitch, letter spacing, plate, outline). It draws the fields only; the
 * caller wraps them in its own Section.
 *
 * item: text, fontFamily, fontSize, fontStyle, align, fill, lineHeight,
 * letterSpacing, bgColor ("" for none), strokeWidth and strokeColor, every one
 * filled in. onChange(patch, key): `key` names the field while a change may
 * come in a run (typing, a slider, a colour being picked) and is null for a
 * single choice, so a caller can keep a run as one undo step. onPreset(preset)
 * replaces what a ready-made look does when the caller stores its text in
 * other units (the default applies the look's fields as they are). fontSize:
 * the size slider's range. action: one control at the end of the looks' row
 * (修圖 puts 刪除 there). extra: { label, control }, one more control at the
 * top of 更多. contentRef reaches the words' field.
 */
export function TextControls({ item, onChange, onPreset, fontSize = TEXT_FONT_SIZE, maxLength, contentRef, action, extra, fontStatus, onRetryFonts }) {
  const [more, setMore] = useState(remembered.more);
  const moreId = useId();
  const toggleMore = () => {
    remembered.more = !more;
    setMore(!more);
  };
  const applyPreset = onPreset || ((preset) => onChange(preset.style, null));
  const moreNames = extra ? [{ label: extra.label }, ...MORE_NAMES] : MORE_NAMES;

  return (
    <>
      <div className="text-looks">
        <div className="chip-row" role="group" aria-label="文字樣式">
          {TEXT_PRESETS.map((preset) => (
            <button key={preset.id} type="button" className="chip" onClick={() => applyPreset(preset)}>
              {preset.label}
            </button>
          ))}
        </div>
        {action}
      </div>
      <Field label="內容">
        <textarea ref={contentRef} rows="2" maxLength={maxLength} value={item.text} onChange={(e) => onChange({ text: e.target.value }, "text")} />
      </Field>
      <FontPicker value={item.fontFamily} onChange={(fontFamily) => onChange({ fontFamily }, null)} fontStatus={fontStatus} onRetryFonts={onRetryFonts} />
      <NumericSlider label="字級" min={fontSize.min} max={fontSize.max} value={item.fontSize} onChange={(value) => onChange({ fontSize: value }, "fontSize")} />
      <div className="field-pair">
        <Segmented label="字型樣式" options={FONT_STYLE_OPTIONS} value={item.fontStyle} onChange={(fontStyle) => onChange({ fontStyle }, null)} />
        <Segmented label="對齊" options={ALIGN_OPTIONS} value={item.align} onChange={(align) => onChange({ align }, null)} />
      </div>
      <ColorField label="文字顏色" value={item.fill} onChange={(fill) => onChange({ fill }, "fill")} />
      <div className="text-more">
        <button type="button" className="text-more__toggle" aria-expanded={more} aria-controls={moreId} onClick={toggleMore}>
          <span>更多</span>
          <span className="text-more__names">
            {moreNames.map(({ label, isOn }, index) => (
              <React.Fragment key={label}>
                {index > 0 && "、"}
                {isOn?.(item) ? (
                  <span className="text-more__on">
                    {label}
                    <span className="selection-chip__dot" aria-hidden="true" />
                    <span className="sr-only">（已開啟）</span>
                  </span>
                ) : (
                  label
                )}
              </React.Fragment>
            ))}
          </span>
          <ChevronDown className="text-more__chevron" size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
        {more && (
          <div id={moreId} className="text-more__body">
            {extra?.control}
            <NumericSlider
              label="行距"
              min={TEXT_LINE_HEIGHT_RANGE.min}
              max={TEXT_LINE_HEIGHT_RANGE.max}
              step={TEXT_LINE_HEIGHT_RANGE.step}
              value={item.lineHeight}
              onChange={(lineHeight) => onChange({ lineHeight }, "lineHeight")}
            />
            <NumericSlider label="字距" min={TEXT_LETTER_SPACING.min} max={TEXT_LETTER_SPACING.max} value={item.letterSpacing} onChange={(letterSpacing) => onChange({ letterSpacing }, "letterSpacing")} />
            <Segmented label="文字底色" options={PLATE_OPTIONS} value={item.bgColor ? "on" : "off"} onChange={(mode) => onChange({ bgColor: mode === "on" ? item.bgColor || TEXT_PLATE_COLOR : "" }, null)} />
            {item.bgColor && <ColorField label="底色" value={item.bgColor} onChange={(bgColor) => onChange({ bgColor }, "bgColor")} />}
            <NumericSlider label="描邊粗細" min={TEXT_STROKE_WIDTH.min} max={TEXT_STROKE_WIDTH.max} value={item.strokeWidth} onChange={(strokeWidth) => onChange({ strokeWidth }, "strokeWidth")} />
            {item.strokeWidth > 0 && <ColorField label="描邊顏色" value={item.strokeColor} onChange={(strokeColor) => onChange({ strokeColor }, "strokeColor")} />}
          </div>
        )}
      </div>
    </>
  );
}
