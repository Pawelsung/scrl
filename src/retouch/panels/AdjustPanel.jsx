import React, { useEffect, useState } from "react";
import { RotateCcw, Wand2 } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { ADJUST_FIELDS, NEUTRAL_RETOUCH_ADJUST } from "../engine/params.js";
import { AUTO_FIELDS, autoAdjustPhoto, isNoAdjustment } from "../autoAdjust.js";

const AUTO_HINT = "依照片內容自動設定光線與色彩，之後可以再手動調整。";
const AUTO_NOTE_MS = 4000;
const autoKey = (adjust) => AUTO_FIELDS.map((id) => adjust[id]).join(",");

const GROUPS = [
  { title: "光線", fields: ["brightness", "contrast", "highlights", "shadows"] },
  { title: "色彩", fields: ["saturation", "warmth"] },
  { title: "細節", fields: ["sharpen", "vignette"] },
];

const fieldById = new Map(ADJUST_FIELDS.map((field) => [field.id, field]));

export default function AdjustPanel({ adjust, onChange, photo }) {
  const changed = ADJUST_FIELDS.some((field) => adjust[field.id] !== 0);
  // What the last press of 智能優化 did, shown in place of the hint for a while,
  // and only as long as the sliders still hold what it set (not after an undo).
  const [autoNote, setAutoNote] = useState(null);
  const noteText = autoNote && autoNote.key === autoKey(adjust) ? autoNote.text : null;
  useEffect(() => {
    if (!autoNote) return undefined;
    const timer = setTimeout(() => setAutoNote(null), AUTO_NOTE_MS);
    return () => clearTimeout(timer);
  }, [autoNote]);

  const runAuto = () => {
    let result;
    try {
      result = autoAdjustPhoto(photo);
    } catch {
      setAutoNote({ key: autoKey(adjust), text: "讀不到這張照片的內容，請再試一次。" });
      return;
    }
    const same = AUTO_FIELDS.every((id) => adjust[id] === result[id]);
    // Sharpen and vignette are the user's own; only the six measured sliders move.
    if (!same) onChange({ ...adjust, ...result }, "adjust:auto");
    setAutoNote({
      key: autoKey(result),
      text: isNoAdjustment(result)
        ? same ? "這張照片不需要調整。" : "這張照片不需要調整，已把光線與色彩歸零。"
        : same ? "已經是智能優化的數值。" : "已自動調整。可以再手動微調，或按復原回到剛才。",
    });
  };

  return (
    <div className="panel-body">
      <Section>
        <button type="button" className="btn btn--block" disabled={!photo} onClick={runAuto}>
          <Wand2 strokeWidth={1.8} size={16} aria-hidden="true" />
          智能優化
        </button>
        <p className="field-hint" role="status">{noteText ?? AUTO_HINT}</p>
      </Section>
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
