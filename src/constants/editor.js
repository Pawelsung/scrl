export const RATIOS = {
  "4:5": { w: 1080, h: 1350 },
  "1:1": { w: 1080, h: 1080 },
  "16:9": { w: 1080, h: 608 },
  "9:16": { w: 1080, h: 1920 },
};

export const TEMPLATES = [
  { id: "blank", name: "空白畫布" },
  { id: "magazine", name: "雜誌留白" },
  { id: "cover", name: "大標題封面" },
  { id: "film", name: "底片拼貼" },
  { id: "split", name: "左右文圖" },
  { id: "frame", name: "留白框版型" },
  { id: "grid4", name: "四格拼貼" },
  { id: "duo", name: "雙圖對照" },
  { id: "triptych", name: "三連圖集" },
  { id: "polaroid", name: "拍立得拼貼" },
  { id: "quote", name: "語錄留白" },
  { id: "product", name: "產品展示" },
  { id: "checker", name: "棋盤拼貼" },
  { id: "swap-square", name: "中心方形互換" },
];

export const FONT_OPTIONS = [
  // Device fonts only: nothing is downloaded, so the exported image uses
  // whichever of these the device has.
  { label: "系統預設", value: "Inter, system-ui, sans-serif" },
  { label: "黑體", value: '"PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif' },
  { label: "明體", value: '"Songti TC", "Noto Serif TC", PMingLiU, serif' },
  { label: "楷體", value: '"Kaiti TC", BiauKai, DFKai-SB, serif' },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Times", value: '"Times New Roman", Times, serif' },
  { label: "Courier", value: '"Courier New", Courier, monospace' },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
  { label: "Trebuchet", value: '"Trebuchet MS", sans-serif' },
  { label: "Impact", value: "Impact, Haettenschweiler, sans-serif" },
];

export const STICKERS = [
  { id: "tape", label: "紙膠帶", type: "tape" },
  { id: "star", label: "星星", type: "star" },
  { id: "circle", label: "圓點", type: "circle" },
  { id: "heart", label: "愛心", type: "heart" },
  { id: "diamond", label: "菱形", type: "diamond" },
  { id: "triangle", label: "三角形", type: "triangle" },
  { id: "spark", label: "閃光", type: "spark" },
];

export const SNAP_THRESHOLD = 18;
export const SNAP_RELEASE = 28;
export const EDGE_OVERDRAG = 140;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 3;
export const SLOT_NUDGE = 24;
export const SLOT_ZOOM_STEP = 0.08;
export const MAX_IMAGE_DIMENSION_DESKTOP = 3200;
export const MAX_IMAGE_DIMENSION_MOBILE = 2200;
// Warm paper tones so a fresh canvas sits with the rest of the interface.
export const DEFAULT_CANVAS_COLOR = "#faf6ef";
export const DEFAULT_CANVAS_COLOR_2 = "#eadfcd";

// At or below this width the three-column desktop layout leaves too little
// room for the canvas, so the editor uses the toolbar-and-sheet layout.
export const COMPACT_LAYOUT_MAX_WIDTH = 1023;

// Selection outline and handles drawn on the canvas; matches the coral accent
// and stays visible on both light and dark artwork. The fill is the light
// scheme's; the dark scheme's comes from the theme (SelectionTransformer).
export const SELECTION_COLOR = "#e5553b";
export const SELECTION_HANDLE_FILL = "#ffffff";

// Small screens open on one slide with a sliver of the next, so the slide is
// large enough to work on and the carousel still reads as scrollable.
export const COMPACT_FIT_SLIDES = 1.12;
// Height kept clear below the canvas for the floating page controls.
export const COMPACT_CONTROLS_RESERVE = 112;
