import React from "react";
import { RotateCcw } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { ADJUST_FIELDS, NEUTRAL_RETOUCH_ADJUST } from "../engine/params.js";

// 智能優化 is a tool of its own in the 編輯 group (RetouchEditor runs it).
const GROUPS = [
  { title: "光線", fields: ["brightness", "contrast", "highlights", "shadows"] },
  { title: "色彩", fields: ["saturation", "warmth"] },
  { title: "細節", fields: ["sharpen", "vignette"] },
];

const fieldById = new Map(ADJUST_FIELDS.map((field) => [field.id, field]));

export default function AdjustPanel({ adjust, onChange }) {
  const changed = ADJUST_FIELDS.some((field) => adjust[field.id] !== 0);
  return (
    <div className="panel-body">
      {GROUPS.map((group, index) => (
        <Section
          key={group.title}
          title={group.title}
          action={index === 0 ? (
            <button type="button" className="btn btn--small" disabled={!changed} onClick={() => onChange({ ...NEUTRAL_RETOUCH_ADJUST }, "adjust:reset")}>
              <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
              全部歸零
            </button>
          ) : null}
        >
          {group.fields.map((id) => {
            const field = fieldById.get(id);
            return (
              <NumericSlider
                key={id}
                label={field.label}
                min={field.min}
                max={field.max}
                value={adjust[id]}
                onChange={(next) => onChange({ ...adjust, [id]: next }, `adjust:${id}`)}
              />
            );
          })}
        </Section>
      ))}
    </div>
  );
}
