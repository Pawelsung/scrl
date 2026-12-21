import React from "react";
import { Loader2, RefreshCw, RotateCcw } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { BACKDROP_COLORS, BACKDROP_MODES, BEAUTY_FIELDS } from "../engine/params.js";

const blurField = BEAUTY_FIELDS.find((field) => field.id === "bgBlur");

// Background blur and the backdrop. Both need the person mask that face
// detection finds, so this panel waits for it the way the beauty panel does.
// The values stay in params.beauty and keep their beauty:* undo keys. Each of
// the two has its own reset: clearing the blur leaves the cut-out alone.
// status: "loading" | "ready" | "none" | "error"
export default function BackgroundPanel({ beauty, onChange, status, onRetry }) {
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
          <span>背景工具沒有準備好，請檢查網路後再試一次。</span>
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
        <span>這張照片裡找不到臉，背景虛化和去背用不上。調色和濾鏡照常可以用。</span>
      </div>
    );
  }

  return (
    <div className="panel-body">
      <Section
        title="虛化"
        action={
          <button type="button" className="btn btn--small" aria-label="虛化歸零" disabled={beauty.bgBlur === 0} onClick={() => onChange({ ...beauty, bgBlur: 0 }, "beauty:bgBlurReset")}>
            <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
            歸零
          </button>
        }
      >
        <NumericSlider label={blurField.label} min={blurField.min} max={blurField.max} value={beauty.bgBlur} onChange={(next) => onChange({ ...beauty, bgBlur: next }, "beauty:bgBlur")} />
      </Section>
      <Section
        title="去背"
        action={
          <button type="button" className="btn btn--small" aria-label="去背歸零" disabled={beauty.bgMode === "none"} onClick={() => onChange({ ...beauty, bgMode: "none" }, "beauty:bgModeReset")}>
            <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
            歸零
          </button>
        }
      >
        <div className="chip-row" role="group" aria-label="去背">
          {BACKDROP_MODES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`chip ${entry.id === beauty.bgMode ? "is-active" : ""}`}
              aria-pressed={entry.id === beauty.bgMode}
              onClick={() => onChange({ ...beauty, bgMode: entry.id }, "beauty:bgMode")}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {beauty.bgMode === "color" && (
          <div className="chip-row" role="group" aria-label="背景顏色">
            {BACKDROP_COLORS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`chip retouch-shade ${entry.id === beauty.bgColor ? "is-active" : ""}`}
                aria-pressed={entry.id === beauty.bgColor}
                onClick={() => onChange({ ...beauty, bgColor: entry.id }, "beauty:bgColor")}
              >
                <span className="retouch-shade__dot" style={{ background: `rgb(${entry.rgb.join(", ")})` }} aria-hidden="true" />
                {entry.label}
              </button>
            ))}
          </div>
        )}
        <span className="field-hint">
          {beauty.bgMode === "clear" ? "透明背景要用 PNG 輸出才留得住；用 JPEG 會變成黑色。" : "去背會把人以外的地方換掉。髮絲邊緣比較粗，背景單純的照片效果最好。"}
        </span>
      </Section>
    </div>
  );
}
