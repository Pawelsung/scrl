import React, { useState } from "react";

export function Field({ label, children, inline = false }) {
  return (
    <label className={`field ${inline ? "field--inline" : ""}`}>
      <span className="field__label">{label}</span>
      {children}
    </label>
  );
}

const HEX_COLOR = /^#?([0-9a-f]{6})$/i;

// A swatch that opens the colour picker, beside a hex box for typing or
// pasting an exact colour. An invalid hex snaps back to the current colour.
export function ColorField({ label, value, onChange, disabled = false }) {
  const [draft, setDraft] = useState(null);
  const commitDraft = () => {
    const match = draft?.trim().match(HEX_COLOR);
    if (match) onChange(`#${match[1].toLowerCase()}`);
    setDraft(null);
  };

  return (
    <div className={`color-field ${disabled ? "is-disabled" : ""}`}>
      <input type="color" aria-label={`${label}選色器`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      <label className="color-field__meta">
        <span className="field__label">{label}</span>
        <input
          className="color-field__hex"
          type="text"
          spellCheck="false"
          autoCapitalize="characters"
          maxLength={7}
          disabled={disabled}
          value={draft ?? value.toUpperCase()}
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
    </div>
  );
}

export function Section({ title, action, children }) {
  return (
    <section className="section">
      {(title || action) && (
        <div className="section__head">
          {title && <h3>{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
