import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bandage, Brush, ChevronLeft, Crop, Eye, Frame, Image as ImageIcon, ImagePlus, Layers, Loader2, Minus, Palette, PersonStanding, Plus, RefreshCw, ScanFace, Shapes, SlidersHorizontal, Sparkles, Sticker, Type, Wand2 } from "lucide-react";
import SidePanel from "../components/layout/SidePanel";
import TopBar from "../components/layout/TopBar";
import { requestWorks } from "../lib/worksRequest.js";
import MobileSheet from "../components/mobile/MobileSheet";
import Dialog from "../components/ui/Dialog";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import { IconButton } from "../components/ui/IconButton";
import { COMPACT_LAYOUT_MAX_WIDTH } from "../constants/editor.js";
import { createCoalescer, emptyHistory, recordHistory, stepBack, stepForward } from "../lib/history.js";
import { downloadBlob } from "../lib/exportImage.js";
import { offerImage, returnEdit, subscribeEditRequests, takeEditRequest } from "../lib/handoff.js";
import { loadFontRequest, waitForFontRequests } from "../lib/fontLoader.js";
import { fontRequests } from "../lib/webFonts.js";
import { getPackInfo, waitForStickerPacks } from "../stickers/index.js";
import { createEngine } from "./engine/engine.js";
import { EXPORT_FORMATS, exportFilename, renderToBlob } from "./engine/exportImage.js";
import { MAX_WORKING_PIXELS, loadPhoto, releasePhoto } from "./engine/imageSource.js";
import { NEUTRAL_PARAMS, isNeutralParams, normalizeParams } from "./engine/params.js";
import { FIT_VIEW, clampView, fitScale, zoomAt } from "./viewMath.js";
import { boxAspect, cropView } from "./cropMath.js";
import CropOverlay from "./CropOverlay";
import OverlayLayer from "./OverlayLayer";
import OverlayPanel from "./panels/OverlayPanel";
import { drawOverlays } from "./overlayDraw.js";
import { DEFAULT_STICKER_SIZE, DEFAULT_TEXT_SIZE, createStickerOverlay, createTextOverlay, exportedOverlays, matrixScale, photoToSurface, placement, surfaceToPhoto } from "./overlays.js";
import BrushLayer from "./BrushLayer";
import BrushPanel from "./panels/BrushPanel";
import FramePanel from "./panels/FramePanel";
import { createEffects, drawFrame, drawStrokes } from "./brushDraw.js";
import { DEFAULT_BRUSH, MAX_STROKES, eraserTouches } from "./brushes.js";
import { frameInsets, framedLayout, isNeutralFrame } from "./frame.js";
import AdjustPanel from "./panels/AdjustPanel";
import BackgroundPanel from "./panels/BackgroundPanel";
import { AUTO_FIELDS, autoAdjustPhoto, isNoAdjustment } from "./autoAdjust.js";
import { filterThumbnails } from "./filterThumbs.js";
import BeautyPanel from "./panels/BeautyPanel";
import BodyPanel from "./panels/BodyPanel";
import HealPanel from "./panels/HealPanel";
import { DEFAULT_BRUSH_SIZE, brushRadius, tapToPhoto } from "./heal.js";
import CropPanel from "./panels/CropPanel";
import FilterPanel from "./panels/FilterPanel";
import RetouchExportPanel from "./panels/RetouchExportPanel";
import "./retouch.css";

// Three groups of tools. The desktop rail and the phone's bottom bar show the
// groups; a group shows its own tools. 智能優化 is an action: it applies at
// once, then opens 調色 where its numbers can be seen and changed.
const CATEGORIES = [
  {
    key: "portrait",
    label: "人像",
    icon: ScanFace,
    tools: [
      { key: "beauty", label: "美顏", icon: Sparkles },
      { key: "heal", label: "修補", icon: Bandage },
      { key: "body", label: "塑形", icon: PersonStanding },
    ],
  },
  {
    key: "edit",
    label: "編輯",
    icon: ImageIcon,
    tools: [
      { key: "auto", label: "智能優化", icon: Wand2, action: true },
      { key: "adjust", label: "調色", icon: SlidersHorizontal },
      { key: "filter", label: "濾鏡", icon: Palette },
      { key: "crop", label: "裁切", icon: Crop },
      { key: "background", label: "背景", icon: Layers },
    ],
  },
  {
    key: "decor",
    label: "裝飾",
    icon: Shapes,
    tools: [
      { key: "text", label: "文字", icon: Type },
      { key: "sticker", label: "貼紙", icon: Sticker },
      { key: "brush", label: "畫筆", icon: Brush },
      { key: "frame", label: "邊框", icon: Frame },
    ],
  },
];
const TOOLS = CATEGORIES.flatMap((category) => category.tools.filter((tool) => !tool.action));
const categoryOf = (key) => CATEGORIES.find((category) => category.key === key) || CATEGORIES[0];
// The tool each group opens with on desktop, until another one is picked.
const OVERLAY_CATEGORY = CATEGORIES.find((category) => category.tools.some((tool) => tool.key === "text")).key;
// Text and stickers are two tools over the one layer of overlays.
const OVERLAY_TOOLS = ["text", "sticker"];
// A phone's tool panel has two heights: the short one for the tool whose
// choices are one row (retouch.css, .retouch--sheet-short), the tall one for
// the rest. A tool's panel keeps its height whatever is picked in it.
const SHORT_TOOLS = ["filter"];
const FIRST_TOOLS = Object.fromEntries(CATEGORIES.map((category) => [category.key, category.tools.find((tool) => !tool.action).key]));
const ZOOM_STEP = 1.25;
const TOAST_MS = 4000;

// What survives a trip to the slicer tab and back. The page is unmounted while
// the other tab shows; the photo and its edits wait here, in memory only.
// editing: 修這張照片 — the photo came from the slicer and goes back to the
// place it came from ({ target }), or null.
const session = { photo: null, params: normalizeParams(NEUTRAL_PARAMS), history: emptyHistory, exportedParams: null, faces: { status: "idle", data: null }, body: { status: "idle", data: null }, editing: null };

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
// Fields with an undo of their own keep ⌘Z; sliders, checkboxes and buttons do not.
const TEXT_FIELD = 'textarea, select, [contenteditable="true"], input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="color"]):not([type="file"]):not([type="button"])';
const isTypingTarget = (target) => target instanceof Element && Boolean(target.closest(TEXT_FIELD));
// A press that moves less than this many pixels is a tap.
const TAP_SLOP = 6;
let overlayCount = 0;
const overlayId = () => `o${Date.now().toString(36)}-${(overlayCount += 1)}`;
const sameParams = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function HoldToCompare({ onChange, className = "pill__label pill__label--button", iconOnly = false }) {
  const [held, setHeld] = useState(false);
  const set = (value) => {
    setHeld(value);
    onChange(value);
  };
  return (
    <button
      type="button"
      className={className}
      aria-pressed={held}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          // preventDefault also stops the click a key press would send.
          e.preventDefault();
          if (!e.repeat) set(true);
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") set(false);
      }}
      onBlur={() => held && set(false)}
      // Screen readers and voice control send a bare click, with no press to
      // hold: for them the button is a switch.
      onClick={(e) => {
        if (e.detail === 0) set(!held);
      }}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={iconOnly ? "按住看原圖" : undefined}
    >
      <Eye size={iconOnly ? 20 : 16} strokeWidth={1.8} aria-hidden="true" />
      {iconOnly ? null : "按住看原圖"}
    </button>
  );
}

export default function RetouchEditor() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= COMPACT_LAYOUT_MAX_WIDTH);
  const [photo, setPhoto] = useState(session.photo);
  // Params and their undo history change together, so they live in one state.
  const [edit, setEdit] = useState(() => ({ params: session.params, history: session.history }));
  const { params, history } = edit;
  const [exportedParams, setExportedParams] = useState(session.exportedParams);
  const [view, setView] = useState(FIT_VIEW);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [comparing, setComparing] = useState(false);
  // Desktop: the open group and the tool shown for each group.
  const [sideCategory, setSideCategory] = useState("portrait");
  const [sideTools, setSideTools] = useState(FIRST_TOOLS);
  // Faces found in the photo: idle → loading → ready | none | error.
  const [faceState, setFaceState] = useState(session.faces);
  const [faceAttempt, setFaceAttempt] = useState(0);
  // Bodies found in the photo, for the shaping tool: the same four states.
  const [bodyState, setBodyState] = useState(session.body);
  const [bodyAttempt, setBodyAttempt] = useState(0);
  const [brushSize, setBrushSize] = useState(DEFAULT_BRUSH_SIZE);
  // The pointer that may turn out to be a tap (repair tool): where it went down.
  const tapRef = useRef(null);
  // The empty text whose hint was just tapped with its tool closed, until the
  // click that follows the tap.
  const hintTapRef = useRef(null);
  // Text and stickers: which one is picked, a text waiting for its field to
  // take focus (just added on desktop, or its hint tapped on the photo), and
  // the downloadable fonts the texts use.
  const [selectedOverlay, setSelectedOverlay] = useState(null);
  const [focusTextId, setFocusTextId] = useState(null);
  const [fontStatus, setFontStatus] = useState({});
  const [fontEpoch, setFontEpoch] = useState(0);
  const [fontRetry, setFontRetry] = useState(0);
  // The brush being used (not part of the edit) and the layer that paints with it.
  const [brush, setBrush] = useState(DEFAULT_BRUSH);
  const brushLayerRef = useRef(null);
  const [sideCollapsed, setSideCollapsed] = useState(false);
  // Phone: the group whose tools the bottom bar shows (null: the groups), and
  // the tool whose sheet is open.
  const [barCategory, setBarCategory] = useState(null);
  // The button pressed to switch the phone's bar is gone after the switch;
  // focus moves to its counterpart instead of falling to the page.
  const barFocusRef = useRef(null);
  const openBarCategory = (key) => {
    barFocusRef.current = "back";
    setBarCategory(key);
  };
  // 返回 goes back to the groups; with a tool open (the bar rides under its
  // panel) it closes the panel too.
  const closeBarCategory = () => {
    // barGroup is the group on show (declared further down, read at click time).
    barFocusRef.current = barGroup?.key ?? barCategory;
    setSheetTool(null);
    setComparing(false);
    setBarCategory(null);
  };
  const [sheetTool, setSheetTool] = useState(null);
  // The open tool sheet's height on a phone: the photo takes the room above it.
  const [sheetHeight, setSheetHeight] = useState(0);
  // Small previews for the filter panel, drawn the first time it opens.
  const [filterThumbs, setFilterThumbs] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState(EXPORT_FORMATS[0].id);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportFail, setExportFail] = useState("");
  const [failedAction, setFailedAction] = useState("save");
  // A finished export waiting for a fresh tap: iOS only opens the share sheet
  // straight from a tap, and rendering the photo takes longer than that allows.
  const [readyExport, setReadyExport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [engineReady, setEngineReady] = useState(0);
  const [toast, setToast] = useState("");
  const [confirmRequest, setConfirmRequest] = useState(null);
  // 修這張照片: where the photo goes back to, and why 套用 last failed.
  const [editing, setEditing] = useState(session.editing);
  const [applyFail, setApplyFail] = useState("");
  // The last export failure, for the 套用 that has no export panel to show it in.
  const exportFailRef = useRef("");

  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const viewportRef = useRef(null);
  const fileRef = useRef(null);
  const engineRef = useRef(null);
  const pointersRef = useRef(new Map());
  const gestureRef = useRef(null);
  const coalescerRef = useRef(null);
  if (!coalescerRef.current) coalescerRef.current = createCoalescer();

  // The tool whose panel is showing: the phone's open sheet, or the desktop
  // panel's tool while it is not folded away. Nothing without a photo.
  const openTool = !photo ? null : isMobile ? sheetTool : sideCollapsed ? null : sideTools[sideCategory];
  // While the crop tool is open the canvas shows the whole frame under a crop
  // box; any other time it shows only what the crop keeps.
  const cropping = openTool === "crop";
  // Room around the photo; on desktop it also clears the floating controls
  // below it, and while cropping it keeps the box's handles inside the viewport.
  const padding = isMobile ? (cropping ? 36 : 16) : 64;
  const cropKey = JSON.stringify(params.crop);
  // What the engine draws in the preview: its pixel size and the photo matrix.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stage = useMemo(() => (photo ? cropView(params.crop, photo.preview, { full: cropping }) : null), [photo, cropKey, cropping]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const exportSize = useMemo(() => (photo ? cropView(params.crop, photo.full) : null), [photo, cropKey]);
  // Mosaic, blur and doodles are painted on the photo while this tool is open.
  const brushActive = openTool === "brush";
  // The border sits outside the picture, so the view is fitted to both. The
  // crop tool shows the whole frame without it.
  const frameKey = JSON.stringify(params.frame);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const previewFrame = useMemo(() => (stage && !cropping && !isNeutralFrame(params.frame) ? frameInsets(params.frame, stage) : null), [stage, cropping, frameKey]);
  const previewSize = useMemo(
    () => (previewFrame ? { width: stage.width + previewFrame.left + previewFrame.right, height: stage.height + previewFrame.top + previewFrame.bottom } : stage),
    [stage, previewFrame],
  );
  // The exported image with its border; without one it is the cropped picture itself.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const exportLayout = useMemo(() => (exportSize ? framedLayout(params.frame, exportSize, MAX_WORKING_PIXELS) : null), [exportSize, frameKey]);
  const displayScale = previewSize ? fitScale(previewSize, viewport, padding) * view.zoom : 0;
  const isNeutral = useMemo(() => isNeutralParams(params), [params]);
  // Edits that exist nowhere but here: changed, and not the version last exported.
  const hasUnexported = Boolean(photo) && !isNeutral && !(exportedParams && sameParams(exportedParams, params));

  // Keep the session copy current so leaving the tab loses nothing.
  useEffect(() => {
    session.photo = photo;
    session.params = params;
    session.history = history;
    session.exportedParams = exportedParams;
    session.faces = faceState.status === "loading" ? { status: "idle", data: null } : faceState;
    session.body = bodyState.status === "loading" ? { status: "idle", data: null } : bodyState;
    session.editing = editing;
  }, [photo, params, history, exportedParams, faceState, bodyState, editing]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= COMPACT_LAYOUT_MAX_WIDTH);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(""), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // Closing the tab with edits that were never exported asks first.
  useEffect(() => {
    if (!hasUnexported) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnexported]);

  // ---- Engine -------------------------------------------------------------

  useEffect(() => {
    let engine;
    try {
      engine = createEngine(canvasRef.current);
    } catch (err) {
      console.warn("[retouch] engine unavailable", err);
      setUnsupported(true);
      return undefined;
    }
    engineRef.current = engine;
    engine.setRestoredListener(() => setEngineReady((n) => n + 1));
    setEngineReady((n) => n + 1);
    return () => {
      engineRef.current = null;
      engine.destroy();
    };
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !photo) return;
    try {
      engine.setPhoto(photo.preview.source, photo.preview.width, photo.preview.height);
    } catch (err) {
      console.error(err);
      setToast("這張照片太大，這台裝置畫不出來。");
    }
  }, [photo, engineReady]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !photo) return undefined;
    engine.setFaces(faceState.data);
    engine.setBody(bodyState.data);
    const frame = requestAnimationFrame(() => {
      engine.render(params, { ...stage, original: comparing });
      // The brush layer copies the fresh picture now, while WebGL still holds it.
      brushLayerRef.current?.sync(canvasRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [photo, params, stage, comparing, engineReady, faceState.data, bodyState.data, brushActive]);

  // Faces are looked for the first time the beauty or background panel is
  // shown for a photo, so nobody downloads the detector who never opens them.
  // The background tools need the person mask that comes with the faces.
  const healActive = openTool === "heal";
  const overlayActive = OVERLAY_TOOLS.includes(openTool);
  // With the tool closed, a tap on an empty text's hint opens it; not while a
  // press on the photo means something else.
  const hintsTappable = !overlayActive && !cropping && !healActive && !brushActive;
  const facesWanted = openTool === "beauty" || openTool === "background";
  useEffect(() => {
    if (!facesWanted || faceState.status !== "idle") return undefined;
    let cancelled = false;
    setFaceState({ status: "loading", data: null });
    (async () => {
      try {
        const { detectFaces } = await import("./face/detector.js");
        const data = await detectFaces(photo.preview);
        if (!cancelled) setFaceState(data ? { status: "ready", data } : { status: "none", data: null });
      } catch (err) {
        console.error("Face detection failed:", err);
        if (!cancelled) setFaceState({ status: "error", data: null });
      }
    })();
    return () => {
      cancelled = true;
      // Switching tools mid-search drops the answer; go back to idle so the
      // next beauty or background panel asks again instead of waiting forever.
      setFaceState((state) => (state.status === "loading" ? { status: "idle", data: null } : state));
    };
    // faceState.status is left out on purpose: this effect sets it to
    // "loading" itself, and re-running then would cancel its own request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facesWanted, photo, faceAttempt]);

  // The same for bodies and the shaping panel, with its own model.
  const bodyVisible = openTool === "body";
  useEffect(() => {
    if (!bodyVisible || bodyState.status !== "idle") return undefined;
    let cancelled = false;
    setBodyState({ status: "loading", data: null });
    (async () => {
      try {
        const { detectBodies } = await import("./body/detector.js");
        const data = await detectBodies(photo.preview, { person: faceState.data?.person });
        if (!cancelled) setBodyState(data ? { status: "ready", data } : { status: "none", data: null });
      } catch (err) {
        console.error("Body detection failed:", err);
        if (!cancelled) setBodyState({ status: "error", data: null });
      }
    })();
    return () => {
      cancelled = true;
      setBodyState((state) => (state.status === "loading" ? { status: "idle", data: null } : state));
    };
    // bodyState.status is left out for the same reason as faceState.status above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyVisible, photo, bodyAttempt]);

  // ---- Edits and history ----------------------------------------------------

  // Dragging the crop box sends several changes between two renders. Each one
  // must build on the one before it, not on the last render, or the undo step
  // recorded at the start of the drag is overwritten by a stale history.
  const editRef = useRef(edit);
  editRef.current = edit;

  const commit = useCallback((patch, key) => {
    const { params, history } = editRef.current;
    const next = normalizeParams({ ...params, ...patch });
    // Pressing the chosen filter again, or + at a slider's limit, is not an edit.
    if (sameParams(next, params)) return;
    const record = coalescerRef.current.shouldRecord(key);
    editRef.current = { params: next, history: record ? recordHistory(history, params) : history };
    setEdit(editRef.current);
  }, []);

  const undo = useCallback(() => {
    const step = stepBack(history, params);
    if (!step) return;
    coalescerRef.current.reset();
    setEdit({ params: step.snapshot, history: step.history });
  }, [history, params]);

  const redo = useCallback(() => {
    const step = stepForward(history, params);
    if (!step) return;
    coalescerRef.current.reset();
    setEdit({ params: step.snapshot, history: step.history });
  }, [history, params]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (!(event.metaKey || event.ctrlKey) || isTypingTarget(event.target)) return;
      // A dialog on top owns the keyboard; nothing behind it should change.
      if (confirmRequest || exportOpen) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      event.preventDefault();
      if (key === "y" || event.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo, confirmRequest, exportOpen]);

  // ---- Text and stickers ------------------------------------------------------

  // Downloads the fonts the texts use, only the slices their characters need
  // (the slicer does the same for its texts).
  const neededFonts = useMemo(() => fontRequests(params.overlays), [params.overlays]);
  const neededFontsRef = useRef(neededFonts);
  neededFontsRef.current = neededFonts;
  const neededFontsKey = neededFonts.map((request) => `${request.key}:${request.text}`).join("|");
  useEffect(() => {
    let live = true;
    const setStatus = (key, state) => live && setFontStatus((prev) => (prev[key] === state ? prev : { ...prev, [key]: state }));
    for (const request of neededFontsRef.current) {
      setFontStatus((prev) => (prev[request.key] === "ready" || prev[request.key] === "loading" ? prev : { ...prev, [request.key]: "loading" }));
      loadFontRequest(request).then(
        (loaded) => {
          setStatus(request.key, "ready");
          // The text is measured and painted again in its real font.
          if (loaded && live) setFontEpoch((epoch) => epoch + 1);
        },
        (error) => {
          console.warn("Font failed to load:", error);
          setStatus(request.key, "error");
        },
      );
    }
    return () => {
      live = false;
    };
  }, [neededFontsKey, fontRetry]);

  const retryFonts = useCallback(() => {
    setFontStatus({});
    setFontRetry((count) => count + 1);
  }, []);

  // A new overlay lands in the middle of what is on screen, upright as shown.
  const addOverlay = (create) => {
    if (!stage || !(displayScale > 0)) return;
    const frame = { width: stage.width * displayScale, height: stage.height * displayScale };
    const aspect = photo.preview.width / photo.preview.height;
    const count = editRef.current.params.overlays.length;
    // The first goes in the very middle, each later one a little further down
    // and right, so two never hide each other exactly.
    const nudge = (count % 5) * 0.03 * Math.min(frame.width, frame.height);
    const centre = { x: frame.width / 2 - view.x + nudge, y: frame.height / 2 - view.y + nudge };
    const item = create(overlayId(), placement(surfaceToPhoto(stage.uvMatrix, aspect, frame.width, frame.height), centre, frame, aspect));
    if (!item) return null;
    commit({ overlays: [...editRef.current.params.overlays, item] }, null);
    setSelectedOverlay(item.id);
    return item;
  };

  // The size a new text gets on the photo as it is shown now: a share of the
  // shorter side. The ready-made looks are fitted to it (OverlayPanel).
  const textBaseSize = useMemo(() => {
    if (!stage || !photo) return DEFAULT_TEXT_SIZE;
    const toPhoto = surfaceToPhoto(stage.uvMatrix, photo.preview.width / photo.preview.height, stage.width, stage.height);
    return Math.min(stage.width, stage.height) * matrixScale(toPhoto) * DEFAULT_TEXT_SIZE;
  }, [stage, photo]);

  const addText = () => {
    const item = addOverlay((id, at) => createTextOverlay(id, at, { rotation: at.rotation, flip: at.flip, size: at.scale * DEFAULT_TEXT_SIZE }));
    // On a phone the keyboard would cover the photo before the text is placed.
    if (item && !isMobile) setFocusTextId(item.id);
  };

  const addSticker = (pack, sticker) => {
    addOverlay((id, at) => createStickerOverlay(id, at, pack.id, sticker, { rotation: at.rotation, flip: at.flip, size: at.scale * DEFAULT_STICKER_SIZE }));
  };

  const clearTextFocus = useCallback(() => setFocusTextId(null), []);

  // The hint of an empty text was tapped on the photo: open the tool if it is
  // not, pick the text and hand its field the keyboard. The person asked for
  // it, so a phone may raise its own.
  const editText = useCallback((id) => {
    if (isMobile) {
      setBarCategory(OVERLAY_CATEGORY);
      setSheetTool("text");
    } else {
      setSideCategory(OVERLAY_CATEGORY);
      setSideTools((prev) => ({ ...prev, [OVERLAY_CATEGORY]: "text" }));
      setSideCollapsed(false);
    }
    setSelectedOverlay(id);
    setFocusTextId(id);
  }, [isMobile]);

  // Picking a text while 貼紙 is open (or a sticker under 文字), on the photo
  // or in the list, opens the tool that has its settings.
  const selectOverlay = useCallback((id) => {
    setSelectedOverlay(id);
    const item = id ? editRef.current.params.overlays.find((entry) => entry.id === id) : null;
    if (!item || !OVERLAY_TOOLS.includes(openTool) || item.type === openTool) return;
    if (isMobile) setSheetTool(item.type);
    else setSideTools((prev) => ({ ...prev, [OVERLAY_CATEGORY]: item.type }));
  }, [isMobile, openTool]);

  // Moving between 文字 and 貼紙 lets go of a pick the new tool has no settings for.
  useEffect(() => {
    if (!OVERLAY_TOOLS.includes(openTool)) return;
    const item = editRef.current.params.overlays.find((entry) => entry.id === selectedOverlay);
    if (item && item.type !== openTool) setSelectedOverlay(null);
    // Only a change of tool lets go; a pick made under this tool stays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTool]);

  // ---- Brush strokes ----------------------------------------------------------

  // One finished stroke is one undo step. False: the stroke is not kept.
  const commitStroke = (stroke) => {
    const strokes = editRef.current.params.strokes;
    if (strokes.length >= MAX_STROKES) return false;
    // An eraser stroke over nothing would only use up a stroke and an undo step.
    if (stroke.tool === "erase" && !eraserTouches(strokes, stroke)) return false;
    commit({ strokes: [...strokes, stroke] }, null);
    return true;
  };

  // ---- 智能優化 and filter previews ---------------------------------------------

  // Sets the light and colour sliders from what the photo shows. Sharpen and
  // vignette are the user's own; only the measured sliders move. 調色 opens
  // so the sliders it set (marked there) can be seen; the toast says how to
  // go back.
  const runAuto = () => {
    if (!photo) return;
    const { adjust } = editRef.current.params;
    let result;
    try {
      result = autoAdjustPhoto(photo.preview);
    } catch {
      setToast("讀不到這張照片的內容，請再試一次。");
      return;
    }
    const same = AUTO_FIELDS.every((id) => adjust[id] === result[id]);
    if (!same) commit({ adjust: { ...adjust, ...result } }, "adjust:auto");
    // The button sits in the 編輯 group on the phone's bar and on the desktop panel alike.
    if (isMobile) setSheetTool("adjust");
    else setSideTools((prev) => ({ ...prev, edit: "adjust" }));
    setToast(
      isNoAdjustment(result)
        ? same ? "這張照片不需要調整。" : "這張照片不需要調整，已把光線與色彩歸零。"
        : same ? "已經是智能優化的數值。" : "已自動調整光線與色彩。可以在「調色」再微調，或按復原回到剛才。",
    );
  };

  useEffect(() => {
    if (openTool !== "filter" || filterThumbs) return undefined;
    // After the panel has been drawn, so opening it is never held up.
    const timer = setTimeout(() => {
      try {
        setFilterThumbs(filterThumbnails(photo.preview));
      } catch (err) {
        // Without previews the filters are still named; nothing else is lost.
        console.warn("[retouch] filter previews unavailable", err);
        setFilterThumbs({});
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [openTool, filterThumbs, photo]);

  // ---- Photo ----------------------------------------------------------------

  const openPhoto = useCallback(async (file) => {
    setLoading(true);
    try {
      const loaded = await loadPhoto(file, engineRef.current?.maxTextureSize);
      setPhoto((previous) => {
        if (previous) releasePhoto(previous);
        return loaded;
      });
      coalescerRef.current.reset();
      setEdit({ params: normalizeParams(NEUTRAL_PARAMS), history: emptyHistory });
      setExportedParams(null);
      setFaceState({ status: "idle", data: null });
      setBodyState({ status: "idle", data: null });
      setSelectedOverlay(null);
      setFilterThumbs(null);
      setView(FIT_VIEW);
      setExportFail("");
      setApplyFail("");
      return true;
    } catch (err) {
      console.error(err);
      setToast("這張照片無法開啟，請換一張試試。");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  // 修這張: a photo sent from the slicer opens here, remembering its place
  // there. A photo with edits nobody kept asks before it is replaced.
  const startEditing = (request) => {
    const file = new File([request.blob], request.name, { type: request.blob.type });
    const open = async () => {
      setSheetTool(null);
      setBarCategory(null);
      // The bar shows 修這張照片 while the photo opens; a photo that cannot
      // be opened leaves things as they were.
      const before = editing;
      setEditing({ target: request.target });
      if (!(await openPhoto(file))) setEditing(before);
    };
    const unsaved = editing ? !isNeutral : hasUnexported;
    if (photo && unsaved) {
      setConfirmRequest({
        title: "換一張照片？",
        body: editing ? "這張照片的修改還沒套用，換照片後就會消失。" : "這張照片目前的修改還沒輸出，換照片後就會消失。",
        confirmLabel: "換照片",
        onConfirm: open,
      });
      return;
    }
    open();
  };
  // 修這張照片 opens with focus on its title: the button that led here is
  // on the slicer's page, which is out of reach until 取消 or 套用.
  useEffect(() => {
    if (!editing) return undefined;
    const frame = requestAnimationFrame(() => rootRef.current?.querySelector(".topbar__title")?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [editing]);
  const startEditingRef = useRef(startEditing);
  startEditingRef.current = startEditing;
  useEffect(() => {
    const receive = () => {
      const request = takeEditRequest();
      if (request) startEditingRef.current(request);
    };
    receive();
    return subscribeEditRequests(receive);
  }, []);

  const pickFile = useCallback((files) => {
    const file = [...(files || [])].find((entry) => entry.type.startsWith("image/") || /\.(heic|heif)$/i.test(entry.name));
    if (!file) {
      if (files?.length) setToast("請選擇照片檔。");
      return;
    }
    if (unsupported) return;
    if (hasUnexported) {
      setConfirmRequest({
        title: "換一張照片？",
        body: "這張照片目前的修改還沒輸出，換照片後就會消失。",
        confirmLabel: "換照片",
        onConfirm: () => openPhoto(file),
      });
      return;
    }
    openPhoto(file);
  }, [unsupported, hasUnexported, openPhoto]);

  const choosePhoto = () => fileRef.current?.click();

  // ---- View: zoom and pan -----------------------------------------------------

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setViewport({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (previewSize) setView((current) => clampView(current, previewSize, viewport, padding));
  }, [previewSize, viewport, padding]);

  const pointFromCentre = useCallback((clientX, clientY) => {
    const rect = viewportRef.current.getBoundingClientRect();
    return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
  }, []);

  // The crop tool always shows the whole frame: no zoom or pan while it is open.
  useEffect(() => setView(FIT_VIEW), [cropping]);

  const zoomBy = useCallback((factor, point = { x: 0, y: 0 }) => {
    if (!previewSize || cropping) return;
    setView((current) => zoomAt(current, factor, point, previewSize, viewport, padding));
  }, [previewSize, viewport, padding, cropping]);

  // Wheel needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return undefined;
    const onWheel = (event) => {
      if (!previewSize) return;
      event.preventDefault();
      const speed = event.ctrlKey ? 0.01 : 0.0015;
      zoomBy(Math.exp(-event.deltaY * speed), pointFromCentre(event.clientX, event.clientY));
    };
    // Safari's trackpad pinch would otherwise zoom the whole page.
    const stopGesture = (event) => event.preventDefault();
    const gestures = ["gesturestart", "gesturechange", "gestureend"];
    element.addEventListener("wheel", onWheel, { passive: false });
    for (const name of gestures) element.addEventListener(name, stopGesture);
    return () => {
      element.removeEventListener("wheel", onWheel);
      for (const name of gestures) element.removeEventListener(name, stopGesture);
    };
  }, [previewSize, zoomBy, pointFromCentre]);

  const startGesture = () => {
    const points = [...pointersRef.current.values()];
    if (points.length === 1) {
      gestureRef.current = { kind: "pan", last: points[0] };
    } else if (points.length >= 2) {
      const [a, b] = points;
      gestureRef.current = {
        kind: "pinch",
        distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
    } else {
      gestureRef.current = null;
    }
  };

  const onPointerDown = (event) => {
    if (!previewSize || cropping || event.target.closest(".canvas-controls, .start-card, .retouch__replace, .retouch__compare")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointersRef.current.set(event.pointerId, pointFromCentre(event.clientX, event.clientY));
    // A second finger makes it a pinch, never a tap.
    hintTapRef.current = null;
    // The hint of an empty text can be tapped while its tool is closed.
    const hintId = event.target.closest?.("[data-text-hint]")?.dataset.textHint || null;
    tapRef.current = pointersRef.current.size === 1 ? { id: event.pointerId, x: event.clientX, y: event.clientY, hintId } : null;
    startGesture();
    if (brushActive) {
      // One finger or the mouse paints; a second finger makes it a pinch and
      // the stroke just begun is dropped.
      if (pointersRef.current.size > 1) brushLayerRef.current?.cancel();
      else if (params.strokes.length >= MAX_STROKES) setToast(`最多 ${MAX_STROKES} 筆，請先按復原或全部清除。`);
      else if (brushLayerRef.current?.start(event)) gestureRef.current = { kind: "brush" };
    }
  };

  const onPointerMove = (event) => {
    if (!pointersRef.current.has(event.pointerId) || !previewSize) return;
    // A mouse button released outside the window never sent its pointerup.
    if (event.pointerType === "mouse" && event.buttons === 0) {
      onPointerEnd(event);
      return;
    }
    pointersRef.current.set(event.pointerId, pointFromCentre(event.clientX, event.clientY));
    const tap = tapRef.current;
    if (tap && tap.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_SLOP) tapRef.current = null;
    const gesture = gestureRef.current;
    if (gesture?.kind === "brush") {
      brushLayerRef.current?.move(event);
      return;
    }
    const points = [...pointersRef.current.values()];
    if (gesture?.kind === "pan" && points.length === 1) {
      const dx = points[0].x - gesture.last.x;
      const dy = points[0].y - gesture.last.y;
      gesture.last = points[0];
      setView((current) => clampView({ ...current, x: current.x + dx, y: current.y + dy }, previewSize, viewport, padding));
    } else if (gesture?.kind === "pinch" && points.length >= 2) {
      const [a, b] = points;
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const factor = distance / gesture.distance;
      const dx = centre.x - gesture.centre.x;
      const dy = centre.y - gesture.centre.y;
      gesture.distance = distance;
      gesture.centre = centre;
      setView((current) => {
        const zoomed = zoomAt(current, factor, centre, previewSize, viewport, padding);
        return clampView({ ...zoomed, x: zoomed.x + dx, y: zoomed.y + dy }, previewSize, viewport, padding);
      });
    }
  };

  const onPointerEnd = (event) => {
    if (!pointersRef.current.delete(event.pointerId)) return;
    const tap = tapRef.current;
    tapRef.current = null;
    if (gestureRef.current?.kind === "brush") brushLayerRef.current?.end();
    // With the repair tool open, a tap on the photo repairs that spot.
    if (healActive && tap && tap.id === event.pointerId && event.type === "pointerup") {
      const at = tapToPhoto(event.clientX, event.clientY, canvasRef.current?.getBoundingClientRect(), photo.preview.width / photo.preview.height, stage?.uvMatrix);
      if (at) commit({ heal: [...params.heal, { ...at, r: brushRadius(brushSize) }] }, `heal:${params.heal.length}`);
    }
    if (hintsTappable && tap?.hintId && tap.id === event.pointerId && event.type === "pointerup") hintTapRef.current = tap.hintId;
    startGesture();
  };

  // The tool opens on the click, not on the pointerup before it: after a
  // finger's tap the browser still sends a mousedown, which would take the
  // focus away from the field again.
  const onClick = () => {
    const id = hintTapRef.current;
    hintTapRef.current = null;
    if (id && hintsTappable) editText(id);
  };

  const onDoubleClick = (event) => {
    if (!previewSize || cropping || event.target.closest(".canvas-controls, .start-card, .retouch__replace, .retouch__compare")) return;
    // Two quick taps with the repair tool are two repairs, not a zoom.
    if (healActive || brushActive) return;
    if (view.zoom > 1) setView(FIT_VIEW);
    else zoomBy(2, pointFromCentre(event.clientX, event.clientY));
  };

  // ---- Export -----------------------------------------------------------------

  const canShare = isMobile && typeof navigator !== "undefined" && typeof navigator.share === "function";

  const renderExport = async (action, formatId = exportFormat) => {
    setExportBusy(true);
    setExportFail("");
    exportFailRef.current = "";
    setFailedAction(action);
    const fail = (message) => {
      exportFailRef.current = message;
      setExportFail(message);
    };
    // Two frames so the spinner is on screen before the full-size render.
    await nextFrame();
    await nextFrame();
    try {
      const { strokes, frame } = params;
      // A text nobody typed into is only a hint on screen: it is not exported.
      const overlays = exportedOverlays(params.overlays);
      const cropped = cropView(params.crop, photo.full);
      // With a border the picture may have to shrink a little to leave it room.
      const layout = framedLayout(frame, cropped, MAX_WORKING_PIXELS);
      const framed = !isNeutralFrame(frame);
      const exportView = layout.scale === 1 ? cropped : { ...cropped, width: layout.content.width, height: layout.content.height, photoScale: cropped.photoScale * layout.scale };
      if (overlays.length) {
        // A text drawn before its font arrives would come out in a fallback
        // font, and a sticker whose pack is missing would not be drawn at all:
        // the export waits and refuses rather than guessing.
        const { missing } = await waitForFontRequests(fontRequests(overlays));
        if (missing.length) {
          fail(`字型「${missing.map((font) => font.label).join("、")}」還沒下載完成，輸出會變成替代字型。請確認網路連線後重試，或把文字改成裝置字型。`);
          return null;
        }
        const missingPacks = await waitForStickerPacks(overlays.filter((item) => item.type === "sticker").map((item) => item.packId));
        if (missingPacks.length) {
          fail(`貼紙包「${missingPacks.map((id) => getPackInfo(id)?.name || id).join("、")}」沒有載入成功，請確認網路連線後重試。`);
          return null;
        }
      }
      let paint;
      if (overlays.length || strokes.length || framed) {
        // The preview's own shape of the photo, so both use the very same numbers.
        const aspect = photo.preview.width / photo.preview.height;
        // Bottom to top: the retouched picture, mosaic and blur, doodles, text
        // and stickers, the border.
        paint = (ctx, width, height, origin) => {
          const m = photoToSurface(exportView.uvMatrix, aspect, width, height);
          const toSurface = [m[0], m[1], m[2], m[3], m[4] + origin.x, m[5] + origin.y];
          const region = { x: origin.x, y: origin.y, width, height };
          if (strokes.length) {
            const effects = createEffects(ctx.canvas, region);
            const scratch = {};
            try {
              drawStrokes(ctx, strokes, toSurface, { region, effects, scratch });
            } finally {
              effects.release();
              if (scratch.canvas) scratch.canvas.width = scratch.canvas.height = 0;
            }
          }
          drawOverlays(ctx, overlays, toSurface);
          if (framed) drawFrame(ctx, frame.color, { content: { width, height }, insets: layout.insets });
        };
      }
      const result = await renderToBlob(photo.full, params, { formatId, faces: faceState.data, body: bodyState.data, view: exportView, paint, margins: framed ? layout.insets : undefined });
      return { ...result, params, filename: exportFilename(photo.name, result.format) };
    } catch (err) {
      console.error("Retouch export failed:", err);
      fail(formatId === "png" ? "輸出失敗。可以改用 JPEG，或關掉其他分頁後再試一次。" : "輸出失敗。請關掉其他分頁後再試一次。");
      return null;
    } finally {
      setExportBusy(false);
    }
  };

  const finishExport = (result) => {
    setExportedParams(result.params);
    setReadyExport(null);
    setExportOpen(false);
  };

  // Returns "shared", "cancelled", "blocked" (needs a fresh tap) or "unavailable".
  const shareResult = async (result) => {
    try {
      const file = new File([result.blob], result.filename, { type: result.blob.type });
      if (!navigator.canShare?.({ files: [file] })) return "unavailable";
      await navigator.share({ files: [file], title: result.filename });
      return "shared";
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
      if (err?.name === "NotAllowedError") return "blocked";
      console.error(err);
      return "unavailable";
    }
  };

  const saveExport = async () => {
    const result = readyExport || (await renderExport("save"));
    if (!result) return;
    if (canShare) {
      const outcome = await shareResult(result);
      if (outcome === "shared") return finishExport(result);
      if (outcome === "cancelled") return setReadyExport(result);
      if (outcome === "blocked" && !readyExport) return setReadyExport(result);
    }
    downloadBlob(result.blob, result.filename);
    finishExport(result);
    setToast(`已輸出 ${result.width}×${result.height} 的照片。`);
  };

  // 放進切圖: the slicer puts it into its current slide and says where.
  const sendToSlicer = async () => {
    const result = readyExport || (await renderExport("send"));
    if (!result) return;
    offerImage(result.blob, result.filename);
    finishExport(result);
    window.location.hash = "#/";
  };

  // Ends 修這張照片 and goes back to the slicer, leaving this page empty: the
  // photo belongs to the slicer, which has it (edited or not) in its place.
  const leaveEditing = () => {
    setPhoto((previous) => {
      if (previous) releasePhoto(previous);
      return null;
    });
    coalescerRef.current.reset();
    setEdit({ params: normalizeParams(NEUTRAL_PARAMS), history: emptyHistory });
    setExportedParams(null);
    setFaceState({ status: "idle", data: null });
    setBodyState({ status: "idle", data: null });
    setSelectedOverlay(null);
    setFilterThumbs(null);
    setSheetTool(null);
    setBarCategory(null);
    setApplyFail("");
    setEditing(null);
    // The page is gone before its effects would copy this over.
    Object.assign(session, { photo: null, params: normalizeParams(NEUTRAL_PARAMS), history: emptyHistory, exportedParams: null, faces: { status: "idle", data: null }, body: { status: "idle", data: null }, editing: null });
    window.location.hash = "#/";
  };

  // 套用: the edited photo, at full size, takes the place of the original in
  // the slicer. A cut-out keeps its transparency, and so does a photo whose
  // background was made transparent here (JPEG would turn it black).
  const applyEdit = async () => {
    if (!editing || !photo || exportBusy) return;
    setApplyFail("");
    const keepsAlpha = photo.type === "image/png" || params.beauty?.bgMode === "clear";
    const result = await renderExport("apply", keepsAlpha ? "png" : "jpeg");
    if (!result) {
      setApplyFail(exportFailRef.current || "套用失敗，請再試一次。");
      return;
    }
    returnEdit({ blob: result.blob, name: result.filename, target: editing.target });
    leaveEditing();
  };

  const cancelEditing = () => {
    if (isNeutral) {
      leaveEditing();
      return;
    }
    setConfirmRequest({
      title: "放棄這次的修改？",
      body: "修改不會套用，切圖裡的照片維持原樣。",
      cancelLabel: "繼續修圖",
      confirmLabel: "放棄修改",
      onConfirm: leaveEditing,
    });
  };

  // A prepared export only matches the edits and format it was made from.
  useEffect(() => setReadyExport(null), [params, exportFormat, photo]);
  // A failed 套用 stops asking for a retry once the person edits on.
  useEffect(() => setApplyFail(""), [params]);

  // Fingers still down when a sheet or dialog covers the photo never lift on it.
  useEffect(() => {
    pointersRef.current.clear();
    gestureRef.current = null;
    brushLayerRef.current?.cancel();
  }, [sheetTool, exportOpen]);

  // ---- Render -----------------------------------------------------------------

  const retryFaces = () => {
    setFaceState({ status: "idle", data: null });
    setFaceAttempt((n) => n + 1);
  };

  const renderPanel = (key) =>
    key === "beauty" ? (
      <BeautyPanel beauty={params.beauty} onChange={(beauty, k) => commit({ beauty }, k)} status={faceState.status} onRetry={retryFaces} compact={isMobile} />
    ) : key === "background" ? (
      <BackgroundPanel beauty={params.beauty} onChange={(beauty, k) => commit({ beauty }, k)} status={faceState.status} onRetry={retryFaces} />
    ) : key === "body" ? (
      <BodyPanel
        body={params.body}
        parts={bodyState.data?.parts}
        onChange={(body, k) => commit({ body }, k)}
        status={bodyState.status}
        onRetry={() => {
          setBodyState({ status: "idle", data: null });
          setBodyAttempt((n) => n + 1);
        }}
      />
    ) : key === "heal" ? (
      <HealPanel spots={params.heal} brushSize={brushSize} onBrushSizeChange={setBrushSize} onClear={() => commit({ heal: [] }, "heal:clear")} />
    ) : key === "crop" ? (
      <CropPanel crop={params.crop} photo={photo.preview} outputSize={exportSize} onChange={(crop, k) => commit({ crop }, k)} />
    ) : OVERLAY_TOOLS.includes(key) ? (
      <OverlayPanel
        mode={key}
        overlays={params.overlays}
        selectedId={selectedOverlay}
        onSelect={setSelectedOverlay}
        onChange={(overlays, k) => commit({ overlays }, k)}
        onAddText={addText}
        onAddSticker={addSticker}
        textBaseSize={textBaseSize}
        compact={isMobile}
        focusTextId={focusTextId}
        onTextFocused={clearTextFocus}
        fontStatus={fontStatus}
        onRetryFonts={retryFonts}
      />
    ) : key === "brush" ? (
      <BrushPanel strokes={params.strokes} brush={brush} onBrushChange={setBrush} onClear={() => commit({ strokes: [] }, null)} />
    ) : key === "frame" ? (
      <FramePanel frame={params.frame} outputSize={exportLayout} onChange={(frame, k) => commit({ frame }, k)} />
    ) : key === "filter" ? (
      <FilterPanel filter={params.filter} onChange={(filter, k) => commit({ filter }, k)} thumbs={filterThumbs} />
    ) : (
      <AdjustPanel adjust={params.adjust} onChange={(adjust, k) => commit({ adjust }, k)} />
    );

  // A group's tools as buttons: on a phone they fill the bottom bar, on
  // desktop they head the group's panel. A tool opens its panel; 智能優化
  // applies at once.
  const renderToolButtons = (category, activeKey, onOpen) =>
    category.tools.map(({ key, label, icon: Icon, action }) => (
      <button
        key={key}
        type="button"
        className={`tool-btn ${!action && key === activeKey ? "is-active" : ""}`}
        data-bar={key}
        aria-pressed={action ? undefined : key === activeKey}
        disabled={!photo}
        onClick={() => (action ? runAuto() : onOpen(key))}
      >
        <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
        <span>{label}</span>
      </button>
    ));

  const exportPanel = photo ? (
    <RetouchExportPanel
      size={photo.full}
      outputSize={exportSize}
      framed={isNeutralFrame(params.frame) ? null : exportLayout}
      original={photo.original}
      format={exportFormat}
      onFormatChange={setExportFormat}
      busy={exportBusy}
      failMessage={exportFail}
      onRetry={failedAction === "send" ? sendToSlicer : saveExport}
      ready={Boolean(readyExport)}
      canShare={canShare}
      onSave={saveExport}
      onSendToSlicer={sendToSlicer}
    />
  ) : null;

  const toolSheetOpen = isMobile && sheetTool !== null;
  const sideGroup = categoryOf(sideCategory);
  // The group whose tools the bar shows: the one picked, or, with a panel
  // open, the open tool's own.
  const sheetGroup = CATEGORIES.find((category) => category.tools.some((tool) => tool.key === sheetTool)) || null;
  const barGroup = toolSheetOpen ? sheetGroup : barCategory ? categoryOf(barCategory) : null;
  const sheetShort = toolSheetOpen && SHORT_TOOLS.includes(sheetTool);
  // The phone's bottom bar: the three groups (and 換照片), or one group's
  // tools behind 返回. While a tool's panel is open a second copy rides at
  // the bottom of the panel, inside its dialog, right over this one, so the
  // bar stays where it was and another tool of the group is one tap away
  // (focus and screen readers stay inside the open panel).
  // Drawn twice while a panel is open: inside the panel, and the page's own
  // copy underneath, which is then taken out of reach and of the a11y tree.
  const renderBar = (covered = false) => (
    <nav
      className="mobile-toolbar"
      aria-label={barGroup ? `${barGroup.label}工具` : "工具"}
      inert={covered ? "" : undefined}
      aria-hidden={covered || undefined}
    >
      <div className="mobile-toolbar__tools">
        {barGroup ? (
          <>
            <button type="button" className="tool-btn" data-bar="back" onClick={closeBarCategory}>
              <ChevronLeft size={22} strokeWidth={1.8} aria-hidden="true" />
              <span>返回</span>
            </button>
            {renderToolButtons(barGroup, sheetTool, setSheetTool)}
          </>
        ) : (
          <>
            {CATEGORIES.map(({ key, label, icon: Icon }) => (
              <button key={key} type="button" className="tool-btn" data-bar={key} disabled={!photo} onClick={() => openBarCategory(key)}>
                <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
            {!editing && (
              <button type="button" className="tool-btn" disabled={unsupported} onClick={choosePhoto}>
                <ImagePlus size={22} strokeWidth={1.8} aria-hidden="true" />
                <span>{photo ? "換照片" : "選擇照片"}</span>
              </button>
            )}
          </>
        )}
      </div>
    </nav>
  );

  // 按住看原圖 on a phone: a round button over the photo, except where a press
  // on the photo means something else.
  const showCompareButton = isMobile && Boolean(photo) && !cropping && !brushActive && !overlayActive;
  // Over the photo while no sheet is open; with a sheet open it rides on the
  // sheet's top edge, inside the dialog, so the keyboard and screen readers
  // can still reach it (the sheet keeps focus inside itself).
  const compareButton = (
    <div className={`retouch__compare ${toolSheetOpen ? "retouch__compare--sheet" : ""}`} onPointerDown={(e) => e.stopPropagation()}>
      <HoldToCompare onChange={setComparing} className="retouch__compare-btn" iconOnly />
    </div>
  );

  // The photo fits the room above the open sheet: its real height, measured,
  // not a guess (retouch.css reads --retouch-sheet-h).
  useEffect(() => {
    if (!toolSheetOpen) return undefined;
    const sheet = rootRef.current?.querySelector(".sheet--peek");
    if (!sheet) return undefined;
    const observer = new ResizeObserver(() => setSheetHeight(sheet.offsetHeight));
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [toolSheetOpen]);
  useEffect(() => {
    const target = barFocusRef.current;
    if (!target) return;
    barFocusRef.current = null;
    // A frame later: a panel closed by 返回 hands focus back first.
    const frame = requestAnimationFrame(() => rootRef.current?.querySelector(`.mobile-toolbar [data-bar="${target}"]`)?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [barCategory, sheetTool]);
  const dialogOpen = exportOpen || Boolean(confirmRequest);
  const zoomPercent = Math.round(view.zoom * 100);
  // The picture inside its border: off-centre when the border is not the same all round.
  const frameShift = previewFrame
    ? { x: ((previewFrame.left - previewFrame.right) / 2) * displayScale, y: ((previewFrame.top - previewFrame.bottom) / 2) * displayScale }
    : { x: 0, y: 0 };
  const canvasStyle = stage
    ? {
        width: `${stage.width * displayScale}px`,
        height: `${stage.height * displayScale}px`,
        transform: `translate(-50%, -50%) translate(${view.x + frameShift.x}px, ${view.y + frameShift.y}px)`,
      }
    : undefined;

  return (
    <div
      ref={rootRef}
      style={toolSheetOpen && sheetHeight ? { "--retouch-sheet-h": `${sheetHeight}px` } : undefined}
      className={`app retouch ${isMobile ? "app--mobile" : "app--desktop"} ${toolSheetOpen ? "retouch--sheet-open" : ""} ${sheetShort ? "retouch--sheet-short" : ""} ${healActive ? "retouch--healing" : ""} ${cropping ? "retouch--cropping" : ""} ${overlayActive ? "retouch--overlaying" : ""} ${brushActive ? "retouch--brushing" : ""} ${previewFrame ? "retouch--framed" : ""}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        if (!dialogOpen && !unsupported && !editing) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        // 修這張照片 works on the photo from the slicer, not a dropped one.
        if (!dialogOpen && !editing) pickFile(e.dataTransfer.files);
      }}
    >
      <TopBar
        mode="retouch"
        onOpenWorks={() => {
          requestWorks();
          window.location.hash = "#/";
        }}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        onUndo={undo}
        onRedo={redo}
        onExport={() => setExportOpen(true)}
        isExporting={exportBusy}
        canExport={!!photo}
        quiet={isMobile && exportOpen}
        editing={editing ? { onCancel: cancelEditing, onApply: applyEdit, applying: exportBusy || loading, canApply: Boolean(photo) && !isNeutral } : null}
      />

      <div className="workspace retouch__workspace" inert={isMobile && exportOpen ? "" : undefined}>
        {!isMobile && (
          <SidePanel
            tabs={CATEGORIES}
            activeTab={sideCategory}
            collapsed={sideCollapsed}
            onTabChange={(key) => {
              if (key === sideCategory && !sideCollapsed) setSideCollapsed(true);
              else {
                setSideCategory(key);
                setSideCollapsed(false);
              }
            }}
          >
            <div className="retouch-tools" role="group" aria-label={`${sideGroup.label}工具`}>
              {renderToolButtons(sideGroup, sideTools[sideCategory], (key) => setSideTools((prev) => ({ ...prev, [sideCategory]: key })))}
            </div>
            {photo ? renderPanel(sideTools[sideCategory]) : <div className="empty-state"><span>先選一張照片，才能開始修圖。</span></div>}
          </SidePanel>
        )}

        <main className="canvas-area">
          <div
            ref={viewportRef}
            className="canvas-viewport retouch__viewport"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onLostPointerCapture={onPointerEnd}
            onClick={onClick}
            onDoubleClick={onDoubleClick}
          >
            {photo && previewFrame && (
              <div
                className="retouch-frame"
                aria-hidden="true"
                style={{
                  width: `${previewSize.width * displayScale}px`,
                  height: `${previewSize.height * displayScale}px`,
                  transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px)`,
                  background: params.frame.color,
                  visibility: comparing ? "hidden" : undefined,
                }}
              />
            )}

            <canvas
              ref={canvasRef}
              className={`retouch__canvas ${params.beauty.bgMode === "clear" ? "retouch__canvas--clear" : ""}`}
              style={canvasStyle}
              hidden={!photo}
              role="img"
              aria-label={photo ? `正在修的照片：${photo.name}` : undefined}
            />

            {photo && stage && (
              <BrushLayer
                ref={brushLayerRef}
                strokes={params.strokes}
                uvMatrix={stage.uvMatrix}
                aspect={photo.preview.width / photo.preview.height}
                style={canvasStyle}
                hidden={comparing}
                active={brushActive}
                brush={brush}
                onCommit={commitStroke}
              />
            )}

            {photo && stage && (
              <OverlayLayer
                overlays={params.overlays}
                uvMatrix={stage.uvMatrix}
                aspect={photo.preview.width / photo.preview.height}
                width={stage.width * displayScale}
                height={stage.height * displayScale}
                style={canvasStyle}
                active={overlayActive && !cropping}
                hidden={comparing}
                selectedId={selectedOverlay}
                fontEpoch={fontEpoch}
                onSelect={selectOverlay}
                onChange={(overlays, k) => commit({ overlays }, k)}
                onEditText={editText}
                hintsTappable={hintsTappable}
              />
            )}

            {photo && previewFrame && previewFrame.radius > 0 && !comparing && (
              <div className="retouch-frame__corners" aria-hidden="true" style={canvasStyle}>
                <span style={{ borderRadius: `${previewFrame.radius * displayScale}px`, boxShadow: `0 0 0 ${previewFrame.radius * displayScale}px ${params.frame.color}` }} />
              </div>
            )}

            {cropping && (
              <CropOverlay
                rect={params.crop}
                aspect={boxAspect(params.crop, photo.preview)}
                style={canvasStyle}
                onChange={(rect, k) => commit({ crop: { ...params.crop, ...rect } }, k)}
              />
            )}

            {dragOver && (
              <div className="drop-hint" aria-hidden="true">
                <ImagePlus size={28} strokeWidth={1.5} />
                放開以開啟照片
              </div>
            )}

            {comparing && photo && (
              <div className="canvas-chip canvas-chip--top" role="status">原圖</div>
            )}

            {loading && (
              <div className="canvas-chip canvas-chip--top" role="status">
                <Loader2 size={14} strokeWidth={1.8} className="spin" aria-hidden="true" />
                正在開啟照片…
              </div>
            )}

            {unsupported ? (
              <div className="empty-state retouch__notice" role="alert">
                <span>這個瀏覽器不支援修圖需要的繪圖功能。請更新瀏覽器後再試；切圖功能不受影響。</span>
              </div>
            ) : !photo && !loading ? (
              <section className="start-card">
                <span className="start-card__mark" aria-hidden="true">
                  <Wand2 size={28} strokeWidth={1.6} />
                </span>
                <h2>修一張照片</h2>
                <p>照片只留在你的裝置，不會上傳。</p>
                <div className="start-card__actions">
                  <button type="button" className="btn btn--primary" onClick={choosePhoto}>
                    <ImagePlus strokeWidth={1.8} size={18} aria-hidden="true" />
                    選擇照片
                  </button>
                </div>
              </section>
            ) : null}

            {!isMobile && photo && !editing && (
              <button type="button" className="btn btn--small retouch__replace" onPointerDown={(e) => e.stopPropagation()} onClick={choosePhoto}>
                <ImagePlus strokeWidth={1.8} size={14} aria-hidden="true" />
                換照片
              </button>
            )}

            {showCompareButton && !toolSheetOpen && compareButton}

            {!isMobile && photo && (
              <div className="canvas-controls" onPointerDown={(e) => e.stopPropagation()}>
                <div className="pill">
                  <HoldToCompare onChange={setComparing} />
                </div>
                {!cropping && (
                  <div className="pill" role="group" aria-label="縮放">
                    <IconButton icon={Minus} label="縮小畫面" size={16} tooltipSide="top" disabled={view.zoom <= 1} onClick={() => zoomBy(1 / ZOOM_STEP)} />
                    <button type="button" className="pill__label pill__label--button" aria-label={`符合畫面（目前 ${zoomPercent}%）`} onClick={() => setView(FIT_VIEW)}>
                      {zoomPercent}%
                      <span className="tooltip tooltip--top" aria-hidden="true">符合畫面</span>
                    </button>
                    <IconButton icon={Plus} label="放大畫面" size={16} tooltipSide="top" onClick={() => zoomBy(ZOOM_STEP)} />
                  </div>
                )}
              </div>
            )}
          </div>

          {isMobile && renderBar(toolSheetOpen)}
        </main>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          pickFile(e.target.files);
          e.target.value = "";
        }}
      />

      {isMobile && (
        <MobileSheet
          open={toolSheetOpen}
          title={TOOLS.find((tool) => tool.key === sheetTool)?.label || "調色"}
          onClose={() => {
            // 完成 hands focus to the bar's button of the tool that was open,
            // which is not the one the panel was opened from once another
            // tool was picked inside it.
            barFocusRef.current = sheetTool;
            setSheetTool(null);
            setComparing(false);
          }}
          peek
          closeLabel="完成"
          float={toolSheetOpen ? (
            <>
              {showCompareButton ? compareButton : null}
              {renderBar()}
            </>
          ) : null}
        >
          {photo && sheetTool ? renderPanel(sheetTool) : null}
        </MobileSheet>
      )}

      {isMobile ? (
        <MobileSheet open={exportOpen} title="輸出" onClose={() => setExportOpen(false)}>
          {exportPanel}
        </MobileSheet>
      ) : (
        <Dialog open={exportOpen} title="輸出" onClose={() => setExportOpen(false)} className="retouch__export-dialog">
          {exportPanel}
        </Dialog>
      )}

      <ConfirmDialog request={confirmRequest} onCancel={() => setConfirmRequest(null)} />

      {applyFail ? (
        <div className="toast toast--fit" role="alert">
          <span>{applyFail}</span>
          <button type="button" className="btn btn--small" onClick={applyEdit} disabled={exportBusy}>
            <RefreshCw strokeWidth={1.8} size={14} aria-hidden="true" />
            重試
          </button>
        </div>
      ) : toast ? (
        <div className="toast toast--fit" role="status" aria-live="polite">
          <span>{toast}</span>
        </div>
      ) : null}
    </div>
  );
}
