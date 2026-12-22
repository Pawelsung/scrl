import React from "react";
import { Download, GalleryHorizontal, Loader2, RefreshCw, Share } from "lucide-react";
import { Segmented } from "../../components/ui/Segmented";

// Same wording as the slicer's export panel.
const FORMAT_OPTIONS = [
  { value: "jpeg", label: "JPEG 檔案較小" },
  { value: "png", label: "PNG 無損" },
];

// size: the working photo; outputSize: what comes out after cropping.
// framed: the exported image when a border is added around that
// ({ width, height, scale }; scale below 1: shrunk to fit this device).
export default function RetouchExportPanel({
  size,
  outputSize = size,
  framed = null,
  original,
  format,
  onFormatChange,
  busy,
  failMessage,
  canShare,
  ready = false,
  onSave,
  onRetry,
  onSendToSlicer,
}) {
  const shrunk = original && (original.width !== size.width || original.height !== size.height);
  const cropped = outputSize.width !== size.width || outputSize.height !== size.height;
  return (
    <div className="export-panel">
      <div className="export-panel__options">
        <Segmented label="檔案格式" options={FORMAT_OPTIONS} value={format} onChange={onFormatChange} />
      </div>
      <p className="field-hint">
        輸出尺寸 {framed ? `${framed.width}×${framed.height}（含邊框${framed.scale < 1 ? "；加上邊框後超過這台裝置能處理的大小，已等比縮小" : `，照片本身 ${outputSize.width}×${outputSize.height}`}）` : `${outputSize.width}×${outputSize.height}`}
        {framed
          ? ""
          : shrunk
          ? `（原檔 ${original.width}×${original.height}，超過這台裝置能處理的大小，已等比縮小${cropped ? "後再裁切" : ""}）`
          : cropped ? `（裁切前 ${size.width}×${size.height}）` : "，與原檔相同"}
      </p>

      {failMessage && (
        <div className="callout callout--warning" role="alert">
          <span>{failMessage}</span>
          <button type="button" className="btn btn--small" onClick={onRetry} disabled={busy}>
            <RefreshCw strokeWidth={1.8} size={14} aria-hidden="true" />
            重試
          </button>
        </div>
      )}

      <div className="export-panel__footer retouch-export__actions">
        <button type="button" className="btn btn--primary btn--block" onClick={onSave} disabled={busy}>
          {busy ? <Loader2 className="spin" strokeWidth={1.8} size={18} aria-hidden="true" /> : canShare ? <Share strokeWidth={1.8} size={18} aria-hidden="true" /> : <Download strokeWidth={1.8} size={18} aria-hidden="true" />}
          {busy ? "正在輸出…" : ready && canShare ? "照片好了，點這裡存到相簿" : canShare ? "存到相簿" : "下載"}
        </button>
        <button type="button" className="btn btn--block" onClick={onSendToSlicer} disabled={busy}>
          <GalleryHorizontal strokeWidth={1.8} size={18} aria-hidden="true" />
          放進切圖
        </button>
      </div>
    </div>
  );
}
