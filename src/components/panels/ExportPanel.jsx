import React from "react";
import { Download, Loader2, RefreshCw, Share } from "lucide-react";
import { Segmented } from "../ui/Segmented";

const FORMAT_OPTIONS = [
  { value: "png", label: "PNG 無損" },
  { value: "jpeg", label: "JPEG 檔案較小" },
];

export default function ExportPanel({
  previews,
  onDownloadOne,
  onSaveOne,
  onDownloadAll,
  isBusy = false,
  isStale = false,
  hasFailed = false,
  failMessage = "",
  onRefresh,
  exportScale,
  onExportScaleChange,
  qualityOptions,
  exportFormat,
  onExportFormatChange,
}) {
  const canDownload = previews.length > 0 && !isBusy && !isStale;

  return (
    <div className="export-panel">
      <div className="export-panel__options">
        <Segmented
          label="輸出畫質"
          options={qualityOptions}
          value={exportScale}
          onChange={onExportScaleChange}
        />
        <Segmented label="檔案格式" options={FORMAT_OPTIONS} value={exportFormat} onChange={onExportFormatChange} />
      </div>

      {hasFailed && (
        <div className="callout callout--warning" role="alert">
          <span>{failMessage || "輸出失敗。可以改用標準畫質或 JPEG，或減少張數後再試一次。"}</span>
          <button type="button" className="btn btn--small" onClick={onRefresh} disabled={isBusy}>
            <RefreshCw strokeWidth={1.8} size={14} aria-hidden="true" />
            重試
          </button>
        </div>
      )}

      {isStale && previews.length > 0 && (
        <div className="callout callout--warning" role="status">
          <span>畫布有變更，請更新預覽再下載。</span>
          <button type="button" className="btn btn--small" onClick={onRefresh} disabled={isBusy}>
            <RefreshCw strokeWidth={1.8} size={14} aria-hidden="true" />
            更新
          </button>
        </div>
      )}

      {previews.length ? (
        <div className="export-grid">
          {previews.map((preview, index) => (
            <figure key={preview.id} className="export-card">
              <div className="export-card__image" style={{ aspectRatio: `${preview.width} / ${preview.height}` }}>
                <img src={preview.src} alt={`第 ${index + 1} 張`} decoding="async" />
                <span className="export-card__badge">{index + 1}</span>
              </div>
              <figcaption className="export-card__actions">
                {onSaveOne && (
                  <button type="button" className="btn btn--small" disabled={!canDownload} onClick={() => onSaveOne(preview, index)}>
                    <Share strokeWidth={1.8} size={14} aria-hidden="true" />
                    存到相簿
                  </button>
                )}
                {/* On phones "存到相簿" already opens the share sheet, so a second button would repeat it. */}
                {onSaveOne ? null : (
                  <button
                    type="button"
                    className="btn btn--small"
                    disabled={!canDownload}
                    onClick={() => onDownloadOne(preview, index)}
                  >
                    <Download strokeWidth={1.8} size={14} aria-hidden="true" />
                    下載
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          {isBusy ? <Loader2 className="spin" strokeWidth={1.8} size={24} aria-hidden="true" /> : null}
          <span>{isBusy ? "正在產生預覽…" : hasFailed ? "預覽沒有產生。" : "還沒有預覽。"}</span>
          {!isBusy && !hasFailed && (
            <button type="button" className="btn btn--small" onClick={onRefresh}>
              <RefreshCw strokeWidth={1.8} size={14} aria-hidden="true" />
              產生預覽
            </button>
          )}
        </div>
      )}

      <div className="export-panel__footer">
        <button type="button" className="btn btn--primary btn--block" onClick={onDownloadAll} disabled={!canDownload}>
          {isBusy ? <Loader2 className="spin" strokeWidth={1.8} size={18} aria-hidden="true" /> : <Download strokeWidth={1.8} size={18} aria-hidden="true" />}
          {isBusy ? "正在輸出…" : `全部下載 ZIP（${previews.length} 張）`}
        </button>
      </div>
    </div>
  );
}
