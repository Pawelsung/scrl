import React from "react";
import { Loader2, RefreshCw, RotateCcw } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { BEAUTY_FIELDS, LIP_COLORS, NEUTRAL_BEAUTY } from "../engine/params.js";

const GROUPS = [
  { title: "膚質", fields: ["blemish", "smooth", "whiten", "darkCircle"] },
  { title: "五官", fields: ["eyeBright", "teeth"] },
  { title: "臉型", fields: ["slim", "smallFace", "smallHead", "bigEye", "nose", "chin", "forehead", "mouth"] },
  { title: "妝容", fields: ["lip", "blush"] },
  { title: "背景", fields: ["bgBlur"] },
];

const fieldById = new Map(BEAUTY_FIELDS.map((field) => [field.id, field]));

// status: "loading" | "ready" | "none" | "error"
export default function BeautyPanel({ beauty, onChange, status, onRetry }) {
  if (status === "loading" || status === "idle") {
    return (
      <div className="empty-state" role="status">
        <Loader2 className="spin" strokeWidth={1.8} size={24} aria-hidden="true" />
        <span>正在找照片裡的臉…</span>
        <span className="field-hint">第一次使用要先下載辨識工具，之後就不用再等。照片不會上傳。</span>
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="panel-body">
        <div className="callout callout--warning" role="alert">
          <span>美顏沒有準備好，請檢查網路後再試一次。</span>
          <button type="button" className="btn btn--small" onClick={onRetry}>
            <RefreshCw strokeWidth={1.8} size={14} aria-hidden="true" />
            重試
          </button>
        </div>
      </div>
    );
  }
  if (status === "none") {
    return (
      <div className="empty-state">
        <span>這張照片裡找不到臉，美顏用不上。調整和濾鏡照常可以用。</span>
      </div>
    );
  }

  // The lipstick shade alone changes nothing, so it does not count.
  const changed = BEAUTY_FIELDS.some((field) => beauty[field.id] !== 0);
  return (
    <div className="panel-body">
      {GROUPS.map((group, index) => (
        <Section
          key={group.title}
          title={group.title}
          action={index === 0 ? (
            <button type="button" className="btn btn--small" disabled={!changed} onClick={() => onChange({ ...NEUTRAL_BEAUTY }, "beauty:reset")}>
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
                value={beauty[id]}
                onChange={(next) => onChange({ ...beauty, [id]: next }, `beauty:${id}`)}
              />
            );
          })}
          {group.title === "妝容" && beauty.lip > 0 && (
            <div className="chip-row" role="group" aria-label="口紅顏色">
              {LIP_COLORS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`chip ${entry.id === beauty.lipColor ? "is-active" : ""}`}
                  aria-pressed={entry.id === beauty.lipColor}
                  onClick={() => onChange({ ...beauty, lipColor: entry.id }, "beauty:lipColor")}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          )}
        </Section>
      ))}
    </div>
  );
}
