// What a text can be set to, shared by 切圖 and 修圖 (TextControls.jsx draws
// the controls). Plain values, so both data models and the tests can read them.
import { FONT_OPTIONS } from "./editor.js";

/**
 * Ready-made looks, one tap each. Sizes are 切圖's canvas pixels. 標題, 副標 and
 * 內文 are plain text: they set size, weight, line pitch and letter spacing,
 * and take the plate off, so a text that was a 標籤 does not keep its dark
 * plate under a heading. The text keeps its colour and outline (in 修圖 a new
 * text is white with a dark outline, which is what keeps it readable on a
 * photo). 標籤 and 描邊 are looks of colour, and set those too.
 */
export const TEXT_PRESETS = [
  { id: "title", label: "標題", style: { fontSize: 96, fontStyle: "bold", lineHeight: 1.1, letterSpacing: 0, bgColor: "" } },
  { id: "subtitle", label: "副標", style: { fontSize: 56, fontStyle: "normal", lineHeight: 1.25, letterSpacing: 2, bgColor: "" } },
  { id: "body", label: "內文", style: { fontSize: 36, fontStyle: "normal", lineHeight: 1.5, letterSpacing: 0, bgColor: "" } },
  { id: "tag", label: "標籤", style: { fontSize: 32, fontStyle: "bold", lineHeight: 1.2, letterSpacing: 6, fill: "#fff8f4", bgColor: "#2b2622", strokeWidth: 0 } },
  { id: "outline", label: "描邊", style: { fontSize: 96, fontStyle: "bold", lineHeight: 1.1, letterSpacing: 0, bgColor: "", fill: "#2b2622", strokeColor: "#ffffff", strokeWidth: 10 } },
];

/** The font size a new text starts with in 切圖; the presets' sizes are read against it. */
export const TEXT_BASE_FONT_SIZE = 64;

export const TEXT_FONT_STYLES = ["normal", "bold", "italic"];
export const TEXT_ALIGNS = ["left", "center", "right"];

export const TEXT_FONT_SIZE = { min: 16, max: 180 };
export const TEXT_LINE_HEIGHT_RANGE = { min: 0.8, max: 2.4, step: 0.05 };
export const TEXT_LETTER_SPACING = { min: -4, max: 40 };
export const TEXT_STROKE_WIDTH = { min: 0, max: 24 };

/** The plate's colour when 底色 is first turned on. */
export const TEXT_PLATE_COLOR = "#2b2622";
/** The plate reaches this far past the text, and is rounded by this much, in font sizes. */
export const TEXT_PLATE_PAD = 0.32;
export const TEXT_PLATE_RADIUS = 0.22;

/**
 * A 切圖 text with every option the controls show filled in. A text made
 * before an option existed has no field for it; these are the values it is
 * drawn with (DraggableText), so the controls show what is on the canvas.
 */
export function withTextDefaults(item) {
  return {
    ...item,
    text: item.text ?? "",
    fontFamily: item.fontFamily || FONT_OPTIONS[0].value,
    fontStyle: item.fontStyle || "normal",
    align: item.align || "left",
    fill: item.fill || "#111111",
    lineHeight: item.lineHeight || 1,
    letterSpacing: item.letterSpacing || 0,
    bgColor: item.bgColor || "",
    strokeWidth: item.strokeWidth || 0,
    strokeColor: item.strokeColor || "#ffffff",
  };
}
