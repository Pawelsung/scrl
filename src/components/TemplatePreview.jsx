import React from "react";
import { DEFAULT_CANVAS_COLOR } from "../constants/editor.js";

// Stand-in "photos" so a thumbnail reads as a finished post, not a wireframe.
const SCENES = [
  { sky: ["#f6c9a0", "#e98f6b"], land: "#b4533a", sun: "#fff3df" },
  { sky: ["#bfd4d2", "#7fa7a6"], land: "#3f6b6a", sun: "#f7efe2" },
  { sky: ["#f0dfb8", "#d9b56c"], land: "#8a6a2e", sun: "#fffaf0" },
  { sky: ["#d9c3d6", "#a583a8"], land: "#5f4467", sun: "#fbf2f7" },
];

function PhotoStandIn({ slot, index, uid }) {
  const scene = SCENES[index % SCENES.length];
  const { x, y, width: w, height: h } = slot;
  const clipId = `${uid}-clip-${index}`;
  const skyId = `${uid}-sky-${index % SCENES.length}`;
  const sunR = Math.min(w, h) * 0.13;
  // Two overlapping hills across the lower part of the frame.
  const hills = `M0 ${h * 0.72} Q${w * 0.28} ${h * 0.48} ${w * 0.55} ${h * 0.7} T${w} ${h * 0.6} V${h} H0 Z`;
  return (
    <g transform={`translate(${x} ${y}) rotate(${slot.rotation || 0})`}>
      <clipPath id={clipId}>
        <rect width={w} height={h} rx={slot.radius || 0} />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <rect width={w} height={h} fill={`url(#${skyId})`} />
        <circle cx={w * 0.7} cy={h * 0.3} r={sunR} fill={scene.sun} opacity="0.9" />
        <path d={hills} fill={scene.land} opacity="0.85" />
      </g>
      {(slot.strokeWidth || 0) > 0 && (
        <rect width={w} height={h} rx={slot.radius || 0} fill="none"
          stroke={slot.stroke || "#ffffff"} strokeWidth={Math.max(3, slot.strokeWidth)} />
      )}
    </g>
  );
}

// A small rendering of the same geometry used when applying this template.
export default function TemplatePreview({ template }) {
  const { preview, previewWidth, previewHeight } = template;
  if (!preview) return null;
  const uid = `tp-${template.id}`;
  // 留白框版型 already ends in the word: it is not said twice.
  const label = `${template.name.replace(/版型$/, "")}版型示意`;
  return (
    <svg className="template-layout-preview" viewBox={`0 0 ${previewWidth} ${previewHeight}`} role="img" aria-label={label}>
      <defs>
        {SCENES.map((scene, index) => (
          <linearGradient key={index} id={`${uid}-sky-${index}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={scene.sky[0]} />
            <stop offset="1" stopColor={scene.sky[1]} />
          </linearGradient>
        ))}
      </defs>
      <rect width={previewWidth} height={previewHeight} fill={DEFAULT_CANVAS_COLOR} />
      {preview.slots.map((slot, index) => (
        <PhotoStandIn key={slot.id} slot={slot} index={index} uid={uid} />
      ))}
      {preview.elements.filter(item => item.type === "text").map(item => (
        <text key={item.id} x={item.x} y={item.y + item.fontSize} fontSize={item.fontSize} fontWeight="700" fill={item.fill || "#2b2622"}>
          {(item.text || "").split("\n").map((line, index) => <tspan key={index} x={item.x} dy={index ? item.fontSize * 1.15 : 0}>{line}</tspan>)}
        </text>
      ))}
    </svg>
  );
}
