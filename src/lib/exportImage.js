import { zipSync } from "fflate";

export const EXPORT_FORMATS = {
  png: { mimeType: "image/png", extension: "png" },
  // IG re-compresses uploads anyway; JPEG files are several times smaller.
  jpeg: { mimeType: "image/jpeg", extension: "jpg", quality: 0.92 },
};

const formatOf = (format) => EXPORT_FORMATS[format] || EXPORT_FORMATS.png;

export const sliceFilename = (index, format = "png") =>
  `carousel_${String(index + 1).padStart(2, "0")}.${formatOf(format).extension}`;

// requestAnimationFrame stops while the page is in the background, so the
// pause between slides falls back to a timer instead of hanging the export.
const nextFrame = () =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, 100);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });

const sliceArea = (index, { singleW, singleH }) => ({ x: index * singleW, y: 0, width: singleW, height: singleH });

// Render slides one by one straight to Blobs. Only one full-size canvas
// exists at a time and no base64 copies are kept, which keeps high-quality
// exports within iOS Safari's canvas memory limits.
export async function renderSlideBlobs(stage, indices, { singleW, singleH, pixelRatio, format = "png" }) {
  const { mimeType, quality } = formatOf(format);
  const blobs = [];
  for (const index of indices) {
    const blob = await stage.toBlob({ ...sliceArea(index, { singleW, singleH }), pixelRatio, mimeType, quality });
    if (!blob) throw new Error(`Slide ${index + 1} produced no image`);
    blobs.push(blob);
    await nextFrame();
  }
  return blobs;
}

// Small JPEG thumbnails for the export preview; never used as the download.
export function renderSlidePreviews(stage, indices, { singleW, singleH, pixelRatio }) {
  return indices.map((index) => {
    const url = stage.toDataURL({ ...sliceArea(index, { singleW, singleH }), pixelRatio, mimeType: "image/jpeg", quality: 0.8 });
    // Konva swallows canvas errors and returns an empty string instead.
    if (typeof url !== "string" || !url.startsWith("data:image/")) throw new Error(`Slide ${index + 1} produced no preview`);
    return url;
  });
}

export async function zipBlobs(blobs, format = "png") {
  const files = {};
  for (const [index, blob] of blobs.entries()) {
    files[sliceFilename(index, format)] = new Uint8Array(await blob.arrayBuffer());
  }
  return new Blob([zipSync(files, { level: 0 })], { type: "application/zip" });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
