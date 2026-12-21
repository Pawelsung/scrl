import React from "react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { FILTERS } from "../engine/filters.js";
import { DEFAULT_FILTER_STRENGTH } from "../engine/params.js";

export default function FilterPanel({ filter, onChange }) {
  const active = FILTERS.some((entry) => entry.id === filter.id) ? filter.id : "none";
  return (
    <div className="panel-body">
      <Section title="濾鏡">
        <div className="chip-row" role="group" aria-label="濾鏡">
          {FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`chip ${entry.id === active ? "is-active" : ""}`}
              aria-pressed={entry.id === active}
              onClick={() => onChange({ id: entry.id, strength: entry.id === active ? filter.strength : DEFAULT_FILTER_STRENGTH }, "filter:id")}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {active !== "none" && (
          <NumericSlider
            label="濾鏡強度"
            min={0}
            max={100}
            value={filter.strength}
            onChange={(strength) => onChange({ id: active, strength }, "filter:strength")}
          />
        )}
      </Section>
    </div>
  );
}
