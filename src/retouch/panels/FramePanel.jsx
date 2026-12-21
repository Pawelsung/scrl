import React from "react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { ColorField, Section } from "../../components/ui/Field";
import { FRAME_STYLES, chooseFrameStyle } from "../frame.js";

/**
 * frame: params.frame. outputSize: the exported image with its border, in pixels.
 * onChange(frame, historyKey).
 */
export default function FramePanel({ frame, outputSize, onChange }) {
  const on = frame.style !== "none";
  return (
    <div className="panel-body">
      <Section title="邊框">
        <div className="chip-row retouch-frame__styles" role="group" aria-label="邊框樣式">
          {FRAME_STYLES.map((entry) => (
            <button key={entry.id} type="button" className={`chip ${entry.id === frame.style ? "is-active" : ""}`} aria-pressed={entry.id === frame.style} onClick={() => onChange(chooseFrameStyle(frame, entry.id), null)}>
              {entry.label}
            </button>
          ))}
        </div>
        {on && (
          <>
            <NumericSlider label="粗細" min={1} max={100} value={frame.size} onChange={(size) => onChange({ ...frame, size }, "frame:size")} />
            <ColorField label="邊框顏色" value={frame.color} onChange={(color) => onChange({ ...frame, color }, "frame:color")} />
          </>
        )}
        <p className="field-hint">
          {on
            ? `邊框加在照片外圍，不會蓋住照片；輸出會變大，加上邊框後是 ${outputSize.width}×${outputSize.height}。`
            : "選一種樣式，邊框會加在照片外圍，不會蓋住照片。"}
        </p>
      </Section>
    </div>
  );
}
