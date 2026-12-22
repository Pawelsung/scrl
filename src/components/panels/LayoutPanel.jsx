import React from "react";
import TemplatePanel from "./TemplatePanel";
import CanvasSettings from "./CanvasSettings";

// 版面: the template, then the slide count, ratio and background, then the
// guides. The same panel on phones and wide screens.
export default function LayoutPanel({ templates, activeTemplateId, onSelectTemplate, project, setProject, showGuides, onToggleGuides }) {
  return (
    <>
      <TemplatePanel templates={templates} activeTemplateId={activeTemplateId} onSelect={onSelectTemplate} />
      <CanvasSettings project={project} setProject={setProject} />
      <div className="panel-body">
        <label className="switch-row">
          <span>拖曳時顯示對齊參考線</span>
          <input type="checkbox" role="switch" checked={showGuides} onChange={onToggleGuides} />
        </label>
      </div>
    </>
  );
}
