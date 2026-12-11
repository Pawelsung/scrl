import React, { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { clamp } from "../../lib/editorUtils.js";

export function NumericSlider({
  label,
  min,
  max,
  step = 1,
  value,
  onChange,
}) {
  // iOS number pads have no minus key, so fields that accept negative values
  // (offsets, rotation) get the full keyboard instead.
  // While the number box is being typed in it holds its own text, so a
  // half-typed value is not clamped out from under the cursor.
  const [draft, setDraft] = useState(null);
  const numericValue = Number(value ?? min);
  const precision = String(step).includes(".") ? String(step).split(".")[1].length : 0;
  const displayValue = precision ? numericValue.toFixed(precision) : String(Math.round(numericValue));
  const clampValue = (next) => clamp(Number(next), Number(min), Number(max));
  const commit = (next) => onChange(clampValue(next));
  const nudge = (dir) => commit(numericValue + Number(step) * dir);
  const progress = ((numericValue - min) / (max - min || 1)) * 100;
  const commitDraft = () => {
    if (draft !== null && draft.trim() !== "" && Number.isFinite(Number(draft))) commit(draft);
    setDraft(null);
  };

  return (
    <div className="slider-field">
      <label className="slider-field__head">
        <span className="field__label">{label}</span>
        <input
          className="slider-field__value"
          type="text"
          inputMode={Number(min) < 0 ? "text" : "decimal"}
          value={draft ?? displayValue}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commitDraft();
              e.target.blur();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(null);
              e.target.blur();
            }
          }}
        />
      </label>
      <div className="slider-field__control">
        <button type="button" onClick={() => nudge(-1)} aria-label={`${label}減少`}>
          <Minus strokeWidth={1.8} size={14} aria-hidden="true" />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={numericValue}
          aria-label={`${label}滑桿`}
          style={{ "--progress": `${progress}%` }}
          onChange={(e) => commit(e.target.value)}
        />
        <button type="button" onClick={() => nudge(1)} aria-label={`${label}增加`}>
          <Plus strokeWidth={1.8} size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
