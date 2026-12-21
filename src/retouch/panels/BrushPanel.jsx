import React from "react";
import { RotateCcw } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { ColorField, Section } from "../../components/ui/Field";
import { DOODLE_SWATCHES, MAX_STROKES } from "../brushes.js";

const TOOLS = [
  { id: "mosaic", label: "馬賽克" },
  { id: "blur", label: "模糊" },
  { id: "doodle", label: "塗鴉" },
  { id: "erase", label: "橡皮擦" },
];

const HINTS = {
  mosaic: "在照片上塗抹，塗過的地方會變成色塊。",
  blur: "在照片上塗抹，塗過的地方會變模糊。",
  doodle: "在照片上畫線。線條會蓋在馬賽克和模糊上面。",
  erase: "塗過的地方，之前畫的馬賽克、模糊和塗鴉都會擦掉。",
};

/**
 * strokes: params.strokes. brush: the page's brush setting (brushes.DEFAULT_BRUSH's
 * shape); it is not part of the edit, so changing it is not an undo step.
 */
export default function BrushPanel({ strokes, brush, onBrushChange, onClear }) {
  const { tool } = brush;
  const full = strokes.length >= MAX_STROKES;
  const setSize = (value) => onBrushChange({ ...brush, sizes: { ...brush.sizes, [tool]: value } });
  const setStrength = (value) => onBrushChange({ ...brush, strengths: { ...brush.strengths, [tool]: value } });
  const setColor = (color) => onBrushChange({ ...brush, color });

  return (
    <div className="panel-body">
      <Section
        title="畫筆"
        action={(
          <button type="button" className="btn btn--small" disabled={strokes.length === 0} onClick={onClear}>
            <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
            全部清除
          </button>
        )}
      >
        <div className="chip-row retouch-brush__tools" role="group" aria-label="畫筆種類">
          {TOOLS.map((entry) => (
            <button key={entry.id} type="button" className={`chip ${entry.id === tool ? "is-active" : ""}`} aria-pressed={entry.id === tool} onClick={() => onBrushChange({ ...brush, tool: entry.id })}>
              {entry.label}
            </button>
          ))}
        </div>
        <NumericSlider label={tool === "doodle" ? "線條粗細" : "筆刷大小"} min={1} max={100} value={brush.sizes[tool]} onChange={setSize} />
        {tool === "mosaic" && <NumericSlider label="格子大小" min={1} max={100} value={brush.strengths.mosaic} onChange={setStrength} />}
        {tool === "blur" && <NumericSlider label="模糊程度" min={1} max={100} value={brush.strengths.blur} onChange={setStrength} />}
        {tool === "doodle" && (
          <>
            <div className="retouch-brush__swatches" role="group" aria-label="常用顏色">
              {DOODLE_SWATCHES.map((color) => (
                <button key={color} type="button" className={`retouch-brush__swatch ${color === brush.color ? "is-active" : ""}`} aria-pressed={color === brush.color} aria-label={`顏色 ${color.toUpperCase()}`} onClick={() => setColor(color)}>
                  <span style={{ background: color }} />
                </button>
              ))}
            </div>
            <ColorField label="線條顏色" value={brush.color} onChange={setColor} />
          </>
        )}
        <p className="field-hint">{HINTS[tool]}用兩指可以縮放和移動照片。</p>
        <p className={`field-hint ${full ? "field-hint--warning" : ""}`} role="status">
          {full ? `已畫 ${strokes.length} 筆，到上限了。請先按復原或全部清除。` : `已畫 ${strokes.length} 筆（最多 ${MAX_STROKES} 筆）。畫錯了可以按復原。`}
        </p>
      </Section>
    </div>
  );
}
