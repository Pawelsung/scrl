import React, { useId, useState } from "react";
import { ChevronDown, Loader2, RefreshCw } from "lucide-react";
import { FONT_OPTIONS } from "../../constants/editor.js";
import { FONT_PREVIEWS } from "../../constants/fontPreviews.js";
import { WEB_FONTS, firstFamily, fontStackOf, webFontOf } from "../../lib/webFonts.js";

const DEFAULT_FONT = FONT_OPTIONS[0].value;

// A downloadable font's name, drawn from outlines shipped with the app, so
// looking through the menu downloads nothing.
function WebFontSample({ font }) {
  const preview = FONT_PREVIEWS[font.id];
  if (!preview) return <span>{font.label}</span>;
  return (
    <svg
      className="font-sample"
      viewBox={`0 0 ${preview.width} ${preview.height}`}
      width={preview.width}
      height={preview.height}
      aria-hidden="true"
      focusable="false"
    >
      <path d={preview.d} fill="currentColor" />
    </svg>
  );
}

function FontSample({ value }) {
  const font = webFontOf(value);
  if (font) return <WebFontSample font={font} />;
  const option = FONT_OPTIONS.find((item) => item.value === value);
  return <span style={{ fontFamily: value }}>{option?.label || firstFamily(value) || "系統預設"}</span>;
}

const labelOf = (value) =>
  webFontOf(value)?.label || FONT_OPTIONS.find((item) => item.value === value)?.label || firstFamily(value) || "系統預設";

// "loading" while any weight of the font is on its way, "error" when one
// failed, "ready" once every weight in use is there.
export const fontStatusOf = (statusByKey, fontId) => {
  const states = Object.entries(statusByKey || {})
    .filter(([key]) => key.startsWith(`${fontId}/`))
    .map(([, state]) => state);
  if (states.includes("error")) return "error";
  if (states.includes("loading")) return "loading";
  return states.length ? "ready" : "idle";
};

export function FontPicker({ value = DEFAULT_FONT, onChange, fontStatus, onRetryFonts }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const current = webFontOf(value);
  const status = current ? fontStatusOf(fontStatus, current.id) : "idle";

  const option = (key, optionValue, label, sample) => {
    const active = optionValue === value || (current && webFontOf(optionValue) === current);
    return (
      <button
        key={key}
        type="button"
        className={`chip font-chip ${active ? "is-active" : ""}`}
        aria-pressed={!!active}
        aria-label={label}
        onClick={() => onChange(optionValue)}
      >
        {sample}
      </button>
    );
  };

  return (
    <div className="field">
      <span className="field__label">字體</span>
      <button
        type="button"
        className="font-picker__current"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`字體：${labelOf(value)}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <FontSample value={value} />
        <ChevronDown className="font-picker__chevron" size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>

      {status === "loading" && (
        <p className="field-hint font-picker__status" role="status">
          <Loader2 className="spin" size={14} strokeWidth={1.8} aria-hidden="true" />
          正在下載「{current.label}」…
        </p>
      )}
      {status === "error" && (
        <div className="font-picker__status" role="alert">
          <p className="field-hint field-hint--warning">
            「{current.label}」沒有下載成功，畫布先用相近的裝置字型顯示，輸出前需要下載完成。
          </p>
          <button type="button" className="btn btn--small" onClick={onRetryFonts}>
            <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />
            重試
          </button>
        </div>
      )}

      {open && (
        <div className="font-picker__list" id={listId}>
          <span className="field__label">裝置字型</span>
          <div className="chip-row" role="group" aria-label="裝置字型">
            {FONT_OPTIONS.map((font) =>
              option(font.label, font.value, font.label, <span style={{ fontFamily: font.value }}>{font.label}</span>),
            )}
          </div>
          <span className="field__label">下載字型</span>
          <p className="field-hint">選用時才下載。輸出的圖片和其他裝置開啟時都會用同一個字型。</p>
          <div className="chip-row" role="group" aria-label="下載字型">
            {WEB_FONTS.map((font) => option(font.id, fontStackOf(font), font.label, <WebFontSample font={font} />))}
          </div>
        </div>
      )}
    </div>
  );
}
