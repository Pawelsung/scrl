import React, { useRef } from "react";

const NEXT_KEYS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

// A radio group: one tab stop, arrow keys move the choice (WAI-ARIA radio pattern).
export function Segmented({ label, options, value, onChange }) {
  const groupRef = useRef(null);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));

  const onKeyDown = (event) => {
    let nextIndex = null;
    if (event.key in NEXT_KEYS) nextIndex = (selectedIndex + NEXT_KEYS[event.key] + options.length) % options.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = options.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    onChange(options[nextIndex].value);
    groupRef.current?.querySelectorAll('[role="radio"]')[nextIndex]?.focus();
  };

  return (
    <div ref={groupRef} className="segmented" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map(({ value: optionValue, label: optionLabel, icon: Icon }, index) => (
        <button
          key={optionValue}
          type="button"
          role="radio"
          aria-checked={value === optionValue}
          tabIndex={index === selectedIndex ? 0 : -1}
          className={value === optionValue ? "is-active" : ""}
          onClick={() => onChange(optionValue)}
        >
          {Icon ? <Icon size={16} strokeWidth={1.8} aria-hidden="true" /> : null}
          {Icon ? <span className="sr-only">{optionLabel}</span> : optionLabel}
          {Icon ? <span className="tooltip" aria-hidden="true">{optionLabel}</span> : null}
        </button>
      ))}
    </div>
  );
}
