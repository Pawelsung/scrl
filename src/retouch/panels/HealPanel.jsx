import React from "react";
import { RotateCcw } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { MAX_HEAL_SPOTS } from "../heal.js";

export default function HealPanel({ spots, brushSize, onBrushSizeChange, onClear }) {
  return (
    <div className="panel-body">
      <Section
        title="修補"
        action={
          <button type="button" className="btn btn--small" disabled={spots.length === 0} onClick={onClear}>
            <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
            全部清除
          </button>
        }
      >
        <NumericSlider label="筆刷大小" min={1} max={100} value={brushSize} onChange={onBrushSizeChange} />
        <p className="field-hint">在照片上點一下痘痘或小瑕疵，會用周圍的膚色補平。筆刷比瑕疵大一點效果最好；放大照片再點會更準。</p>
        <p className="field-hint" role="status">
          已修補 {spots.length} 處（最多 {MAX_HEAL_SPOTS} 處）。點錯了可以按復原。
        </p>
      </Section>
    </div>
  );
}
