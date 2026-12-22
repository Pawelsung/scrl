import React, { useEffect, useState } from "react";
import { Copy, Download, FolderOpen, Plus, Trash2, Wrench } from "lucide-react";
import { Field, Section } from "../ui/Field";
import { IconButton } from "../ui/IconButton";
import { MAX_PROJECT_NAME_LENGTH } from "../../lib/projectStore.js";

const formatEdited = (timestamp) =>
  timestamp
    ? new Date(timestamp).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "";

const formatBytes = (bytes) => {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
};

// The name is committed on blur or Enter, so each keystroke is not a save.
function ProjectNameField({ name, onRename }) {
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);

  return (
    <Field label="目前作品的名稱">
      <input
        className="text-input"
        type="text"
        value={draft}
        maxLength={MAX_PROJECT_NAME_LENGTH}
        onChange={(e) => setDraft(e.target.value)}
        data-escape-reverts=""
        onFocus={(e) => e.target.select()}
        onBlur={() => onRename(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.target.blur();
          if (e.key === "Escape") {
            e.stopPropagation();
            setDraft(name);
          }
        }}
      />
    </Field>
  );
}

export default function FilePanel({
  draftStatus,
  onExportJson,
  onImportJson,
  onClearDraft,
  onRepairSwap,
  projects = [],
  currentProjectId,
  projectName,
  isBusy = false,
  storageInfo,
  onRenameProject,
  onOpenProject,
  onNewProject,
  onDuplicateProject,
  onDeleteProject,
}) {
  const storageNearlyFull = !!storageInfo && storageInfo.usage / storageInfo.quota > 0.8;

  return (
    <div className="panel-body">
      <div className="callout">
        作品自動儲存在這個瀏覽器{draftStatus ? `（${draftStatus}）` : ""}。換裝置或清除瀏覽器資料前，請先匯出作品檔。
      </div>

      {/* The panel is headed 我的作品, so this part has no heading of its own. */}
      <Section
        action={
          <button type="button" className="btn btn--small" onClick={onNewProject} disabled={isBusy}>
            <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
            新作品
          </button>
        }
      >
        <ProjectNameField name={projectName} onRename={onRenameProject} />

        {projects.length ? (
          <ul className="project-list">
            {projects.map((project) => {
              const isCurrent = project.id === currentProjectId;
              const details = [
                isCurrent ? "編輯中" : null,
                project.slides ? `${project.slides} 張` : null,
                project.ratioKey,
              ].filter(Boolean).join(" · ");
              return (
                <li key={project.id} className={`project-item ${isCurrent ? "is-current" : ""}`}>
                  <button
                    type="button"
                    className="project-item__open"
                    onClick={() => onOpenProject(project.id)}
                    disabled={isBusy || isCurrent}
                    aria-current={isCurrent ? "true" : undefined}
                  >
                    <span className="project-item__thumb">
                      {project.thumb && <img src={project.thumb} alt="" loading="lazy" />}
                    </span>
                    <span className="project-item__text">
                      <strong>{project.name}</strong>
                      <small>{details}</small>
                      <small>{formatEdited(project.updatedAt)}</small>
                    </span>
                  </button>
                  <div className="project-item__actions">
                    <IconButton
                      icon={Copy}
                      label={`複製「${project.name}」`}
                      tooltipAlign="end"
                      onClick={() => onDuplicateProject(project.id)}
                      disabled={isBusy}
                    />
                    <IconButton
                      icon={Trash2}
                      label={`刪除「${project.name}」`}
                      variant="danger"
                      tooltipAlign="end"
                      onClick={() => onDeleteProject(project)}
                      disabled={isBusy}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="field-hint">還沒有儲存的作品。開始編輯後，作品會自動出現在這裡。</p>
        )}

        {storageInfo && (
          <p className={`field-hint ${storageNearlyFull ? "field-hint--warning" : ""}`} role={storageNearlyFull ? "status" : undefined}>
            已使用 {formatBytes(storageInfo.usage)}，這個瀏覽器最多約可用 {formatBytes(storageInfo.quota)}。
            {storageNearlyFull && "空間快滿了，請匯出作品檔，並刪除不需要的作品。"}
          </p>
        )}
      </Section>

      <Section title="作品檔">
        <div className="list-actions">
          <button type="button" className="list-action" onClick={onExportJson}>
            <Download size={18} strokeWidth={1.8} aria-hidden="true" />
            <span>
              <strong>匯出作品檔</strong>
              <small>目前作品含照片的 .json，可在其他裝置繼續編輯</small>
            </span>
          </button>
          <button type="button" className="list-action" onClick={onImportJson} disabled={isBusy}>
            <FolderOpen size={18} strokeWidth={1.8} aria-hidden="true" />
            <span>
              <strong>開啟作品檔</strong>
              <small>會存成新的作品，目前的作品不受影響</small>
            </span>
          </button>
          {onRepairSwap && (
            <button type="button" className="list-action" onClick={onRepairSwap}>
              <Wrench size={18} strokeWidth={1.8} aria-hidden="true" />
              <span>
                <strong>修復方形圖框對齊</strong>
                <small>保留照片，重設中心方形位置</small>
              </span>
            </button>
          )}
        </div>
      </Section>

      <Section title="危險區域">
        <button type="button" className="list-action list-action--danger" onClick={onClearDraft} disabled={isBusy}>
          <Trash2 size={18} strokeWidth={1.8} aria-hidden="true" />
          <span>
            <strong>刪除全部作品</strong>
            <small>刪除這個瀏覽器裡所有作品與照片</small>
          </span>
        </button>
      </Section>
    </div>
  );
}
