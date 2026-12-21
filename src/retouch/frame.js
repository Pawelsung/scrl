// A border around the finished picture, as plain numbers so it can be tested.
//
// The border is added outside the picture: nothing of the photo is covered,
// and the exported image grows by the border on each side. A frame is
// { style, size, color }; `size` is a slider (1..100) for the border's width,
// measured against the picture's shorter side so it looks the same on the
// preview and on the full-size export.

export const FRAME_STYLES = [
  { id: "none", label: "無", color: "#ffffff" },
  { id: "white", label: "白邊", color: "#ffffff" },
  { id: "black", label: "黑邊", color: "#000000" },
  { id: "polaroid", label: "拍立得", color: "#ffffff" },
  { id: "rounded", label: "圓角白邊", color: "#ffffff" },
];

export const DEFAULT_FRAME_SIZE = 30;
export const NEUTRAL_FRAME = Object.freeze({ style: "none", size: DEFAULT_FRAME_SIZE, color: "#ffffff" });

// Border width at the two ends of the slider, as fractions of the shorter side.
const BORDER_MIN = 0.01;
const BORDER_MAX = 0.15;
// A polaroid's bottom margin, in border widths.
const POLAROID_BOTTOM = 4;
// Corner radius of the "rounded" style, as a fraction of the shorter side.
const ROUNDED_RADIUS = 0.06;
const HEX = /^#[0-9a-f]{6}$/i;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function normalizeFrame(frame) {
  const style = FRAME_STYLES.find((entry) => entry.id === frame?.style) || FRAME_STYLES[0];
  return {
    style: style.id,
    size: clamp(Math.round(Number(frame?.size) || DEFAULT_FRAME_SIZE), 1, 100),
    color: typeof frame?.color === "string" && HEX.test(frame.color) ? frame.color.toLowerCase() : style.color,
  };
}

/** True when no border is drawn. Its remembered width and colour are not a change. */
export const isNeutralFrame = (frame) => normalizeFrame(frame).style === "none";

/** Choosing a style also takes its own colour. */
export function chooseFrameStyle(frame, id) {
  const style = FRAME_STYLES.find((entry) => entry.id === id) || FRAME_STYLES[0];
  return normalizeFrame({ ...frame, style: style.id, color: style.color });
}

/**
 * The border around a picture of `content` (width × height, pixels): how far
 * it reaches out on each side, and the radius of the picture's rounded
 * corners. All whole pixels; all zero without a frame.
 */
export function frameInsets(frame, content) {
  const f = normalizeFrame(frame);
  if (f.style === "none" || !(content?.width > 0 && content?.height > 0)) return { left: 0, top: 0, right: 0, bottom: 0, radius: 0 };
  const short = Math.min(content.width, content.height);
  const border = Math.max(1, Math.round(short * (BORDER_MIN + ((BORDER_MAX - BORDER_MIN) * (f.size - 1)) / 99)));
  return {
    left: border,
    top: border,
    right: border,
    bottom: f.style === "polaroid" ? border * POLAROID_BOTTOM : border,
    radius: f.style === "rounded" ? Math.max(1, Math.round(short * ROUNDED_RADIUS)) : 0,
  };
}

/**
 * The exported image with its border: `content` is the picture's own size
 * inside it and width × height the whole image. When the whole would pass
 * `maxPixels` (a canvas that large comes out blank on iOS) everything is
 * scaled down together; `scale` says by how much (1: not at all).
 */
export function framedLayout(frame, content, maxPixels = Infinity) {
  const total = (size) => {
    const insets = frameInsets(frame, size);
    return { insets, width: size.width + insets.left + insets.right, height: size.height + insets.top + insets.bottom };
  };
  let size = { width: Math.max(1, Math.round(content.width)), height: Math.max(1, Math.round(content.height)) };
  let out = total(size);
  let scale = 1;
  // Rounding can leave the first guess a few pixels over, so it is tried again.
  for (let attempt = 0; attempt < 8 && out.width * out.height > maxPixels; attempt += 1) {
    scale *= Math.sqrt(maxPixels / (out.width * out.height)) * 0.999;
    size = { width: Math.max(1, Math.floor(content.width * scale)), height: Math.max(1, Math.floor(content.height * scale)) };
    out = total(size);
  }
  return { scale, content: size, insets: out.insets, width: out.width, height: out.height };
}
