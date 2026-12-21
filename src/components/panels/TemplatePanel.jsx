import React from "react";
import TemplatePreview from "../TemplatePreview";

export default function TemplatePanel({ templates, activeTemplateId, onSelect }) {
  return (
    <div className="panel-body">
      <div className="callout">套用後會重新排版，已放進圖框的照片會依序帶到新圖框。</div>
      <div className="template-grid">
        {templates.map((template) => (
          <button
            key={template.id}
            type="button"
            className={`template-card ${activeTemplateId === template.id ? "is-active" : ""}`}
            aria-pressed={activeTemplateId === template.id}
            onClick={() => onSelect(template.id)}
          >
            <span className="template-card__preview">
              <TemplatePreview template={template} />
            </span>
            <span className="template-card__name">{template.name}</span>
            {template.description && <span className="template-card__desc">{template.description}</span>}
          </button>
        ))}
      </div>
      {activeTemplateId === "swap-square" && (
        <div className="callout">
          <strong>使用方式</strong>
          <span>先點上方圖框選第一張照片，再選第二張；中央的方形圖框會自動換成另一張照片。</span>
        </div>
      )}
    </div>
  );
}
