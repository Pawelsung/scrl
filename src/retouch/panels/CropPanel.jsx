import React from "react";
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCcwSquare, RotateCwSquare } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { CROP_RATIOS, MAX_STRAIGHTEN, NEUTRAL_CROP, STRAIGHTEN_STEP, boxAspect, fitRatio, flipCrop, isNeutralCrop, rotateCrop } from "../cropMath.js";

/**
 * crop: params.crop. photo: any size of the photo (only its shape matters).
 * outputSize: the full-size result in pixels, for the hint.
 */
export default function CropPanel({ crop, photo, outputSize, onChange }) {
  const changed = !isNeutralCrop(crop) || crop.ratio !== NEUTRAL_CROP.ratio;

  const chooseRatio = (id) => {
    const next = { ...crop, ratio: id };
    onChange({ ...next, ...fitRatio(crop, boxAspect(next, photo)) }, "crop:ratio");
  };

  return (
    <div className="panel-body">
      <Section
        title="比例"
        action={(
          <button type="button" className="btn btn--small" disabled={!changed} onClick={() => onChange({ ...NEUTRAL_CROP }, "crop:reset")}>
            <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
            重設裁切
          </button>
        )}
      >
        <div className="chip-row" role="group" aria-label="裁切比例">
          {CROP_RATIOS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`chip ${entry.id === crop.ratio ? "is-active" : ""}`}
              aria-pressed={entry.id === crop.ratio}
              onClick={() => chooseRatio(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <p className="field-hint">拖曳照片上的框線或四個角來選範圍。裁切後是 {outputSize.width}×{outputSize.height}。</p>
      </Section>

      <Section title="旋轉與翻轉">
        <div className="retouch-crop__actions">
          <button type="button" className="btn btn--small" onClick={() => onChange(rotateCrop(crop, -1, photo), null)}>
            <RotateCcwSquare strokeWidth={1.8} size={14} aria-hidden="true" />
            向左轉 90°
          </button>
          <button type="button" className="btn btn--small" onClick={() => onChange(rotateCrop(crop, 1, photo), null)}>
            <RotateCwSquare strokeWidth={1.8} size={14} aria-hidden="true" />
            向右轉 90°
          </button>
          <button type="button" className="btn btn--small" onClick={() => onChange(flipCrop(crop, "x"), null)}>
            <FlipHorizontal2 strokeWidth={1.8} size={14} aria-hidden="true" />
            水平翻轉
          </button>
          <button type="button" className="btn btn--small" onClick={() => onChange(flipCrop(crop, "y"), null)}>
            <FlipVertical2 strokeWidth={1.8} size={14} aria-hidden="true" />
            垂直翻轉
          </button>
        </div>
      </Section>

      <Section title="校正">
        <NumericSlider
          label="水平校正"
          min={-MAX_STRAIGHTEN}
          max={MAX_STRAIGHTEN}
          step={STRAIGHTEN_STEP}
          value={crop.straighten}
          onChange={(straighten) => onChange({ ...crop, straighten }, "crop:straighten")}
        />
      </Section>
    </div>
  );
}
