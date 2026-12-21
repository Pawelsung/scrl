import React from "react";
import { Loader2, RefreshCw, RotateCcw } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { BODY_FIELDS, NEUTRAL_BODY } from "../engine/params.js";

// status: "loading" | "ready" | "none" | "error"
// parts: which sliders this photo has something for (body/geometry.js bodyParts)
export default function BodyPanel({ body, parts, onChange, status, onRetry }) {
  if (status === "loading" || status === "idle") {
    return (
      <div className="empty-state" role="status">
        <Loader2 className="spin" strokeWidth={1.8} size={24} aria-hidden="true" />
        <span>正在找照片裡的身體…</span>
        <span className="field-hint">第一次使用要先下載辨識工具，之後就不用再等。照片不會上傳。</span>
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="panel-body">
        <div className="callout callout--warning" role="alert">
          <span>塑形沒有準備好，請檢查網路後再試一次。</span>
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
        <span>這張照片裡找不到身體，塑形用不上。全身或半身照才能用，調整和濾鏡照常可以用。</span>
      </div>
    );
  }

  const shown = BODY_FIELDS.filter((field) => parts?.[field.id]);
  const others = BODY_FIELDS.filter((field) => field.id !== "height" && !parts?.[field.id]);
  const changed = BODY_FIELDS.some((field) => body[field.id] !== 0);
  return (
    <div className="panel-body">
      <Section
        title="身形"
        action={
          <button type="button" className="btn btn--small" disabled={!changed} onClick={() => onChange({ ...NEUTRAL_BODY }, "body:reset")}>
            <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
            全部歸零
          </button>
        }
      >
        {shown.map((field) => (
          <NumericSlider
            key={field.id}
            label={field.label}
            min={field.min}
            max={field.max}
            value={body[field.id]}
            onChange={(next) => onChange({ ...body, [field.id]: next }, `body:${field.id}`)}
          />
        ))}
        {parts?.shoulder && <span className="field-hint">肩寬往左是窄肩，往右是寬肩。</span>}
        {parts?.height && <span className="field-hint">增高會把髖部到腳底那一段橫向整排拉長，同一高度的背景也會跟著拉長。</span>}
        {others.length > 0 && <span className="field-hint">{others.map((field) => field.label).join("、")}用不上：這張照片看不到對應的部位。</span>}
        {!parts?.height && <span className="field-hint">增高用不上：要站直、看得到髖部，而且頭頂上方或腳底下方還有空間。</span>}
      </Section>
    </div>
  );
}
