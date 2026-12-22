import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Konva from "konva";
import { pinchPosition, toLocalVector, finishPinch } from "./lib/pinchTransform.js";

// The editor already uses a full-resolution, multi-slide canvas. Device DPR
// multiplication can exhaust mobile canvas memory; exports set their own ratio.
Konva.pixelRatio = 1;

import { Stage, Layer, Rect, Line } from "react-konva";

import { detachSwapSlot, alignSwapBase } from "./lib/slotImageTransform.js";
import { setCanvasInteracting } from "./lib/canvasInteraction.js";

import { ChevronLeft, ChevronRight, GalleryHorizontal, ImagePlus, Layers, LayoutTemplate, Minus, Plus, RectangleVertical, Shapes, X } from "lucide-react";
import TopBar from "./components/layout/TopBar";
import SidePanel from "./components/layout/SidePanel";
import Dialog from "./components/ui/Dialog";
import ConfirmDialog from "./components/ui/ConfirmDialog";
import { IconButton } from "./components/ui/IconButton";
import LayoutPanel from "./components/panels/LayoutPanel";
import AssetPanel from "./components/panels/AssetPanel";
import ElementsPanel from "./components/panels/ElementsPanel";
import FilePanel from "./components/panels/FilePanel";
import WorksPopover from "./components/layout/WorksPopover";
import { takeWorksRequest } from "./lib/worksRequest.js";
import LayersPanel from "./components/panels/LayersPanel";
import ExportPanel from "./components/panels/ExportPanel";
import Inspector from "./components/inspector/Inspector";
import { ArrangeControls } from "./components/inspector/TransformControls";
import MobileSheet from "./components/mobile/MobileSheet";
import MobileToolbar from "./components/mobile/MobileToolbar";
import { DraggableImage } from "./components/canvas/DraggableImage";
import { DraggableText } from "./components/canvas/DraggableText";
import { SelectionTransformer } from "./components/canvas/SelectionTransformer";
import { StickerShape } from "./components/canvas/StickerShape";
import { TemplateSlot } from "./components/canvas/TemplateSlot";
import { InspectorContent } from "./components/inspector/InspectorContent";
import { COMPACT_CONTROLS_RESERVE, COMPACT_FIT_SLIDES, COMPACT_LAYOUT_MAX_WIDTH, DEFAULT_CANVAS_COLOR, DEFAULT_CANVAS_COLOR_2, MAX_IMAGE_DIMENSION_DESKTOP, MAX_IMAGE_DIMENSION_MOBILE, MAX_ZOOM, MIN_ZOOM, RATIOS, SLOT_NUDGE, SLOT_ZOOM_STEP, STICKERS, TEMPLATES } from "./constants/editor.js";
import { clamp, createGradientStops, createSlot, loadImageFile, getRotatedGeometry, getSelectedTypeLabel, getShortestAngleDelta, getSlotLabel, hasTransparency, hexToRgba, listEmptyFrameTargets, normalizeRotation, resizeImageSource, rotateDelta, uid } from "./lib/editorUtils.js";
import { buildTemplateLayout, normalizeLayerOrder } from "./lib/templateLayout.js";
import { downloadBlob, renderSlideBlobs, renderSlidePreviews, sliceFilename, zipBlobs } from "./lib/exportImage.js";
import { maxSlidesFor } from "./lib/canvasLimits.js";
import { carryManagedText, carrySlotPhotos, isCustomSlot, itemsBeyond, scaleItemsY } from "./lib/relayout.js";
import { mapLimited } from "./lib/asyncPool.js";
import { DRAFT_LOAD_FAILED, DRAFT_PENDING, DRAFT_SAVED, DRAFT_SAVE_FAILED, draftStatusText } from "./lib/draftStatus.js";
import { findEditTarget, framesSharingPhoto, pendingImageCount, refitFreePhoto, requestEdit, subscribeEditResults, subscribeHandoff, takeEditResults, takePendingImages } from "./lib/handoff.js";
import { DEFAULT_PROJECT_NAME, cleanProjectName, clearAllProjects, deleteProject, duplicateProject, estimateStorage, listProjects, loadInitialProject, loadProject, newProjectId, renameProject, requestPersistentStorage, saveProject, setCurrentProjectId } from "./lib/projectStore.js";
import { describeLayers, isSelectable, moveLayer, moveLayerOnto } from "./lib/layers.js";
import { fontRequests } from "./lib/webFonts.js";
import { findPackSticker, getLoadedStickerPack, getPackInfo, loadStickerPack, waitForStickerPacks } from "./stickers/index.js";
import { useStickerPacksVersion } from "./stickers/useStickerPack.js";
import { loadFontRequest, waitForFontRequests } from "./lib/fontLoader.js";
import { changedKeys, createCoalescer, emptyHistory, recordHistory, stepBack, stepForward } from "./lib/history.js";
import { MAX_PROJECT_FILE_BYTES, ProjectValidationError, sanitizeProject } from "./lib/projectSchema.js";

const TEMPLATE_APPLIED_MESSAGE = "已套用模板。";
const MAX_IMAGE_FILE_BYTES = 50 * 1024 * 1024;
// Remembers which project this tab has open, so a reload returns to it even
// when another tab has since opened a different one.
const TAB_PROJECT_KEY = "scrl_project_id";
const PROJECT_THUMB_WIDTH = 240;

function readTabProjectId() {
  try {
    return sessionStorage.getItem(TAB_PROJECT_KEY);
  } catch {
    return null;
  }
}


// Keeps one function identity for the lifetime of the component while always
// calling the latest version, so memoised canvas nodes are not re-rendered
// just because the editor itself re-rendered.
function useLatestCallback(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args) => ref.current(...args), []);
}

export default function App({ active = true }) {
  // False while another tab (修圖) covers this one: the editor stays mounted
  // to keep its state, but must not answer shortcuts or pastes meant for that tab.
  const activeRef = useRef(active);
  activeRef.current = active;
  const [slides, setSlides] = useState(3);
  const [ratioKey, setRatioKey] = useState("4:5");
  const [backgroundMode, setBackgroundMode] = useState("solid");
  const [bgPrimary, setBgPrimary] = useState(DEFAULT_CANVAS_COLOR);
  const [bgSecondary, setBgSecondary] = useState(DEFAULT_CANVAS_COLOR_2);
  const [images, setImages] = useState([]);
  const [elements, setElements] = useState([]);
  const [templateSlots, setTemplateSlots] = useState([]);
  const [layerOrder, setLayerOrder] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [previews, setPreviews] = useState([]);
  const [containerSize, setContainerSize] = useState({ w: 1200, h: 700 });
  const [templateId, setTemplateId] = useState("blank");
  const [showGuides, setShowGuides] = useState(true);
  const [modifiers, setModifiers] = useState({ shift: false, alt: false, ctrlOrMeta: false });

  const [userZoom, setUserZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isExporting, setIsExporting] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const isInteractingRef = useRef(false);
  const [saveFallback, setSaveFallback] = useState(null);
  const [exportScale, setExportScale] = useState(1);
  const [exportFormat, setExportFormat] = useState("png");
  const [exportFailed, setExportFailed] = useState(false);
  const [exportFailMessage, setExportFailMessage] = useState("");
  // Downloadable fonts: status per face ("noto-sans-tc/700/normal" → "loading"
  // | "ready" | "error"), and a counter that tells texts to measure again
  // after a font arrives.
  const [fontStatus, setFontStatus] = useState({});
  const [fontEpoch, setFontEpoch] = useState(0);
  const [fontRetry, setFontRetry] = useState(0);
  const [draftState, setDraftState] = useState("");
  const [exportError, setExportError] = useState("");
  // A message whose toast also offers 復原 (the change it reports is one undo step).
  const [undoableMessage, setUndoableMessage] = useState("");
  const [previewsStale, setPreviewsStale] = useState(false);
  useEffect(() => {
    if (!exportError) return undefined;
    const timer = setTimeout(() => setExportError(""), 5000);
    return () => clearTimeout(timer);
  }, [exportError]);
  useEffect(() => {
    setPreviewsStale(true);
  }, [slides, ratioKey, backgroundMode, bgPrimary, bgSecondary, elements, templateSlots, layerOrder]);
  const [liveGuides, setLiveGuides] = useState({ vertical: [], horizontal: [] });
  const selectableNodesRef = useRef(new Map());
  const [selectableNodeRevision, setSelectableNodeRevision] = useState(0);
  const liveGuidesRef = useRef(liveGuides);
  const liveGuidesRafRef = useRef(null);

  // The ref is the source of truth so undo and redo read and write the history
  // in one place instead of inside a state updater; the state only re-renders.
  const [history, setHistoryState] = useState(emptyHistory);
  const historyRef = useRef(emptyHistory);
  const coalescerRef = useRef(null);
  if (!coalescerRef.current) coalescerRef.current = createCoalescer();
  const setHistory = (next) => {
    historyRef.current = next;
    setHistoryState(next);
  };
  const clearHistory = () => {
    coalescerRef.current.reset();
    setHistory(emptyHistory);
  };
  const historyLockRef = useRef(false);
  const hasHydratedDraftRef = useRef(false);
  const autosaveTimerRef = useRef(null);
  const [draftLoadFailed, setDraftLoadFailed] = useState(false);
  const [projectId, setProjectId] = useState(null);
  const projectIdRef = useRef(null);
  const [projectName, setProjectName] = useState(DEFAULT_PROJECT_NAME);
  const projectNameRef = useRef(DEFAULT_PROJECT_NAME);
  const [projects, setProjects] = useState([]);
  const [storageInfo, setStorageInfo] = useState(null);
  const [isProjectBusy, setIsProjectBusy] = useState(false);
  const projectBusyRef = useRef(false);
  const draftDirtyRef = useRef(false);
  // Bumped to make the autosave effect run again for changes it had to skip.
  const [projectSaveTick, setProjectSaveTick] = useState(0);
  // Bumped in the same update that replaces the canvas (a project opened or
  // started). The autosave effect compares it with the last value it saw, so
  // it can tell that update apart from an edit without relying on timing.
  const [canvasEpoch, setCanvasEpoch] = useState(0);
  const seenCanvasEpochRef = useRef(0);
  const saveReplacedCanvasRef = useRef(false);
  const flushDraftRef = useRef(null);
  const keyDownHandlerRef = useRef(null);

  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth <= COMPACT_LAYOUT_MAX_WIDTH : false
  );
  const [mobileTab, setMobileTab] = useState("layout");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [sideTab, setSideTab] = useState("layout");
  const [sidePanelCollapsed, setSidePanelCollapsed] = useState(false);
  const openSideTab = (key) => {
    setSideTab(key);
    setSidePanelCollapsed(false);
  };
  // 我的作品 opens from the works button in the top bar: a sheet on phones, a
  // panel under the button on wide screens.
  const [worksOpen, setWorksOpen] = useState(false);
  const worksButtonRef = useRef(null);
  const closeWorks = useCallback(() => setWorksOpen(false), []);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);

  const containerRef = useRef(null);
  const panLayerRef = useRef(null);
  const scaleBoxRef = useRef(null);
  const realSizeRef = useRef(null);
  const zoomPreviewRef = useRef(null);
  const pinchFrameRef = useRef({ raf: null, args: null });
  const mobileScrollbarThumbRef = useRef(null);
  const stageRef = useRef(null);
  const fileRef = useRef(null);
  const importRef = useRef(null);
  const panRef = useRef(pan);

  const gestureRef = useRef({
    isPanning: false,
    pinchMode: "viewport",
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    pinchStartDistance: 0,
    pinchStartAngle: 0,
    pinchStartZoom: 1,
    pinchStartPan: { x: 0, y: 0 },
    pinchCenter: { x: 0, y: 0 },
    pinchStartObject: null,
    pinchLastRatio: 1,
    pinchLastAngleDelta: 0,
    pinchTargetType: null,
    pinchTargetId: null,
    pinchLocked: false,
  });

  const singleW = RATIOS[ratioKey].w;
  const singleH = RATIOS[ratioKey].h;
  const canvasW = singleW * slides;
  const canvasH = singleH;
  useEffect(() => {
    setTemplateSlots(previous => {
      const aligned = previous.map(slot => alignSwapBase(slot, singleW, canvasH));
      return aligned.some((slot, index) => slot !== previous[index]) ? aligned : previous;
    });
  }, [templateSlots, singleW, canvasH]);
  const exportW = Math.round(singleW * exportScale);
  const exportH = Math.round(singleH * exportScale);
  const hasStartedProject = images.length > 0 || elements.length > 0 || templateSlots.length > 0;

  const selectedItem = elements.find((el) => el.id === selectedId) || null;
  const selectedSlot = templateSlots.find((slot) => slot.id === selectedSlotId) || null;
  const mobileWorkspaceReserve = 0;
  const registerSelectableNode = useCallback((kind, id, node) => {
    const key = `${kind}:${id}`;
    if (node) {
      if (selectableNodesRef.current.get(key) === node) return;
      selectableNodesRef.current.set(key, node);
    } else {
      if (!selectableNodesRef.current.has(key)) return;
      selectableNodesRef.current.delete(key);
    }
    setSelectableNodeRevision((value) => value + 1);
  }, []);
  const setObjectInteracting = useCallback((value) => {
    isInteractingRef.current = value;
    setCanvasInteracting(value);
  }, []);
  const selectElementById = useCallback((id) => {
    setSelectedId(id);
    setSelectedSlotId(null);
  }, []);
  const selectSlotById = useCallback((id) => {
    setSelectedSlotId(id);
    setSelectedId(null);
  }, []);
  const setViewportInteracting = useCallback((value) => {
    isInteractingRef.current = value;
    setIsInteracting(value);
  }, []);
  const selectedNode = useMemo(() => {
    if (selectedSlot?.swapLayer === "base") return null;
    if (selectedSlot) return selectableNodesRef.current.get(`slot:${selectedSlot.id}`) || null;
    if (selectedItem) return selectableNodesRef.current.get(`element:${selectedItem.id}`) || null;
    return null;
  }, [selectedItem, selectedSlot, selectableNodeRevision]);
  const selectedNodeType = selectedSlot ? "slot" : selectedItem?.type || null;
  const visibleLayerOrder = useMemo(
    () => normalizeLayerOrder(layerOrder, elements, templateSlots),
    [layerOrder, elements, templateSlots]
  );

  const compactSnapshotRefs = (snap) => {
    const srcToAsset = new Map(images.map((img) => [img.src, img.id]));
    const nextElements = (snap.elements || []).map((item) => {
      // Drop any id left over from an earlier hydrate, so a removed or
      // replaced photo never leaves a stale reference in the draft.
      const { sourceAssetId: _stale, ...item_ } = item;
      const assetId = item_.src ? srcToAsset.get(item_.src) : null;
      if (!assetId) return item_;
      const { src, ...rest } = item_;
      return { ...rest, sourceAssetId: assetId };
    });
    const nextSlots = (snap.templateSlots || []).map((slot) => {
      const { imageAssetId: _stale, ...slot_ } = slot;
      const assetId = slot_.imageSrc ? srcToAsset.get(slot_.imageSrc) : null;
      if (!assetId) return slot_;
      const { imageSrc, ...rest } = slot_;
      return { ...rest, imageAssetId: assetId };
    });

    return {
      ...snap,
      elements: nextElements,
      templateSlots: nextSlots,
    };
  };

  const hydrateSnapshotRefs = (snap) => {
    const availableImages = Array.isArray(snap.images) ? snap.images : images;
    const assetToSrc = new Map(availableImages.map((img) => [img.id, img.src]));
    return {
      ...snap,
      images: availableImages,
      elements: (snap.elements || []).map((item) =>
        !item.src && item.sourceAssetId && assetToSrc.has(item.sourceAssetId)
          ? { ...item, src: assetToSrc.get(item.sourceAssetId) }
          : item
      ),
      templateSlots: (snap.templateSlots || []).map((slot) =>
        !slot.imageSrc && slot.imageAssetId && assetToSrc.has(slot.imageAssetId)
          ? { ...slot, imageSrc: assetToSrc.get(slot.imageAssetId) }
          : slot
      ),
    };
  };

  const captureSnapshot = ({ includeImages = true } = {}) => ({
    slides,
    ratioKey,
    backgroundMode,
    bgPrimary,
    bgSecondary,
    ...(includeImages ? { images } : {}),
    elements,
    templateSlots,
    layerOrder,
    templateId,
  });

  const applySnapshot = (snap) => {
    const hydrated = hydrateSnapshotRefs(snap);
    setSlides(hydrated.slides);
    setRatioKey(hydrated.ratioKey);
    setBackgroundMode(hydrated.backgroundMode);
    setBgPrimary(hydrated.bgPrimary);
    setBgSecondary(hydrated.bgSecondary);
    if (Array.isArray(snap.images)) setImages(hydrated.images);
    setElements(hydrated.elements || []);
    setTemplateSlots(hydrated.templateSlots || []);
    setLayerOrder(normalizeLayerOrder(hydrated.layerOrder, hydrated.elements || [], hydrated.templateSlots || []));
    setTemplateId(hydrated.templateId);
    setSelectedId(null);
    setSelectedSlotId(null);
  };

  // Call before a change. `coalesceKey` names a kind of continuous edit (a
  // slider drag, a held arrow key) so the whole run becomes one undo step.
  // `withImages` also remembers the photo library, for the few changes that
  // alter it (removing a photo, opening a project). The photos themselves are
  // shared strings, so this costs no extra memory.
  const pushHistory = (coalesceKey, { withImages = false } = {}) => {
    if (historyLockRef.current) return;
    if (!coalescerRef.current.shouldRecord(typeof coalesceKey === "string" ? coalesceKey : null)) return;
    setHistory(recordHistory(historyRef.current, compactSnapshotRefs(captureSnapshot({ includeImages: withImages }))));
  };

  // Makes `id` the project this tab edits and saves to.
  const adoptProject = (id, name) => {
    projectIdRef.current = id;
    projectNameRef.current = name;
    setProjectId(id);
    setProjectName(name);
    try {
      sessionStorage.setItem(TAB_PROJECT_KEY, id);
    } catch {
      // Storage blocked: the next launch opens the most recent project instead.
    }
    setCurrentProjectId(id).catch(() => {});
  };

  const refreshProjects = () => {
    listProjects()
      .then(setProjects)
      .catch((err) => console.error("Failed to list projects:", err));
    estimateStorage().then(setStorageInfo);
  };

  // A small picture of the first slide for the project list. Read straight
  // from the stage with the selection handles and slide dividers hidden for
  // the instant it takes; nothing is repainted on screen in between.
  const captureProjectThumb = () => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const handles = [...stage.find("Transformer"), ...stage.find(".editor-overlay")].filter((node) => node.visible());
    try {
      handles.forEach((node) => node.visible(false));
      const url = stage.toDataURL({
        x: 0,
        y: 0,
        width: singleW,
        height: singleH,
        pixelRatio: PROJECT_THUMB_WIDTH / singleW,
        mimeType: "image/jpeg",
        quality: 0.7,
      });
      return typeof url === "string" && url.startsWith("data:image/") ? url : undefined;
    } catch {
      return undefined;
    } finally {
      handles.forEach((node) => node.visible(true));
    }
  };

  // Reads the stored project. Autosave stays off until this succeeds: saving the
  // empty editor after a failed read would overwrite a project that may still be intact.
  const restoreDraft = () => {
    let cancelled = false;
    const enableEditing = (autosave) => {
      setTimeout(() => {
        historyLockRef.current = false;
        hasHydratedDraftRef.current = autosave;
      }, 0);
    };

    loadInitialProject(readTabProjectId())
      .then((draft) => {
        if (cancelled) return;
        if (draft?.snapshot) {
          historyLockRef.current = true;
          applySnapshot(sanitizeProject(draft.snapshot));
          clearHistory();
          adoptProject(draft.id, draft.name);
          if (draft.missingImages > 0) {
            setExportError(`有 ${draft.missingImages} 張照片已不在這個瀏覽器裡，請重新上傳。`);
          }
        } else {
          adoptProject(newProjectId(), DEFAULT_PROJECT_NAME);
        }
        setDraftLoadFailed(false);
        // After 重試: the bar stops saying the work could not be read.
        setDraftState((state) => (state === DRAFT_LOAD_FAILED ? "" : state));
        enableEditing(true);
        refreshProjects();
      })
      .catch((err) => {
        console.error("Failed to restore draft:", err);
        if (cancelled) return;
        setDraftLoadFailed(true);
        setDraftState(DRAFT_LOAD_FAILED);
        enableEditing(false);
      });

    return () => {
      cancelled = true;
    };
  };

  useEffect(() => {
    requestPersistentStorage();
    return restoreDraft();
  }, []);

  const persistDraft = () => {
    const id = projectIdRef.current;
    if (!id) return Promise.resolve();
    draftDirtyRef.current = false;
    return saveProject(id, compactSnapshotRefs(captureSnapshot()), {
      name: projectNameRef.current,
      thumb: captureProjectThumb(),
    })
      .then(() => {
        setDraftState(DRAFT_SAVED);
        refreshProjects();
      })
      .catch((err) => {
        console.error("Failed to save draft:", err);
        draftDirtyRef.current = true;
        setDraftState(DRAFT_SAVE_FAILED);
      });
  };

  // Always the latest render's closure, for the page-hide listener below.
  flushDraftRef.current = () => {
    if (!hasHydratedDraftRef.current || !draftDirtyRef.current) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    persistDraft();
  };

  // Mobile browsers often discard a hidden page without warning, so pending
  // changes are written as soon as the page is hidden instead of after the debounce.
  useEffect(() => {
    const flush = () => flushDraftRef.current?.();
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  useEffect(() => {
    if (canvasEpoch !== seenCanvasEpochRef.current) {
      // The canvas was replaced, not edited: what is on it is already stored,
      // unless it came from a project file and still has to be saved once.
      seenCanvasEpochRef.current = canvasEpoch;
      if (!saveReplacedCanvasRef.current) return;
      saveReplacedCanvasRef.current = false;
    }
    if (!hasHydratedDraftRef.current) return;
    if (isInteractingRef.current) return;

    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }

    draftDirtyRef.current = true;
    setDraftState(DRAFT_PENDING);
    autosaveTimerRef.current = setTimeout(persistDraft, isMobile ? 1500 : 900);

    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [
    slides,
    ratioKey,
    backgroundMode,
    bgPrimary,
    bgSecondary,
    images,
    elements,
    templateSlots,
    layerOrder,
    templateId,
    isInteracting,
    isMobile,
    draftLoadFailed,
    projectSaveTick,
    canvasEpoch,
  ]);

  const [confirmRequest, setConfirmRequest] = useState(null);

  const clearSavedDraft = () => {
    setConfirmRequest({
      title: "刪除全部作品？",
      body: `這個瀏覽器裡的 ${Math.max(projects.length, 1)} 個作品，連同照片和復原紀錄都會刪除，無法復原。需要的話，請先匯出作品檔。`,
      confirmLabel: "刪除全部作品",
      onConfirm: clearEverything,
    });
  };

  const discardUnreadableDraft = () => {
    setConfirmRequest({
      title: "改開一個新作品？",
      body: "會開一個空白的新作品來編輯。讀不到的那份不會被蓋掉，仍留在這個瀏覽器裡；如果只是暫時讀不到，可以先按「重試」。",
      confirmLabel: "開新作品",
      onConfirm: () => {
        adoptProject(newProjectId(), DEFAULT_PROJECT_NAME);
        hasHydratedDraftRef.current = true;
        setDraftLoadFailed(false);
        setDraftState("");
      },
    });
  };

  // Puts the editor back to an empty canvas. Stored projects are not touched.
  const resetEditorState = () => {
    historyLockRef.current = true;

    setSlides(3);
    setRatioKey("4:5");
    setBackgroundMode("solid");
    setBgPrimary(DEFAULT_CANVAS_COLOR);
    setBgSecondary(DEFAULT_CANVAS_COLOR_2);
    setImages([]);
    setElements([]);
    setTemplateSlots([]);
    setLayerOrder([]);
    setTemplateId("blank");
    setSelectedId(null);
    setSelectedSlotId(null);
    clearHistory();
    setUserZoom(1);
    setPan({ x: 0, y: 0 });
    setPreviews([]);
  };

  // Stops autosave and returns a function that puts it back as it was, for
  // when the operation that needed the pause fails.
  const pauseAutosave = () => {
    const wasHydrated = hasHydratedDraftRef.current;
    const wasDirty = draftDirtyRef.current;
    hasHydratedDraftRef.current = false;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    draftDirtyRef.current = false;
    return () => {
      hasHydratedDraftRef.current = wasHydrated;
      draftDirtyRef.current = wasDirty;
      if (wasHydrated && wasDirty) setProjectSaveTick((tick) => tick + 1);
    };
  };

  // Runs `change` (which replaces what is on the canvas) with autosave paused,
  // so the canvas being replaced is never written under the wrong project.
  const replaceCanvas = (change, { saveAfter = false } = {}) => {
    pauseAutosave();
    change();
    saveReplacedCanvasRef.current = saveAfter;
    setCanvasEpoch((epoch) => epoch + 1);
    setDraftState("");
    // Safe to resume at once: the new canvas and the project it belongs to
    // were set together above, so any save from here on writes the right one.
    hasHydratedDraftRef.current = true;
    setTimeout(() => {
      historyLockRef.current = false;
    }, 0);
  };

  // Writes pending changes of the open project. Resolves to false when they
  // could not be saved, in which case the caller must not leave the project.
  const saveOpenProject = async () => {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    if (hasHydratedDraftRef.current && draftDirtyRef.current) await persistDraft();
    return !draftDirtyRef.current;
  };

  // One project operation at a time: a second tap while one is still reading
  // or writing would otherwise mix two projects together.
  const runProjectTask = async (task) => {
    if (projectBusyRef.current) return;
    projectBusyRef.current = true;
    setIsProjectBusy(true);
    try {
      await task();
    } catch (err) {
      console.error("Project operation failed:", err);
      setExportError("作品操作失敗，請再試一次。");
    } finally {
      projectBusyRef.current = false;
      setIsProjectBusy(false);
      refreshProjects();
    }
  };

  const SAVE_FIRST_FAILED = "目前的作品存不進去，先不切換。請先匯出作品檔再試。";

  const showProject = (project) => {
    replaceCanvas(() => {
      historyLockRef.current = true;
      applySnapshot(sanitizeProject(project.snapshot));
      clearHistory();
      setUserZoom(1);
      setPan({ x: 0, y: 0 });
      setPreviews([]);
      adoptProject(project.id, project.name);
    });
    // Just read from storage, so there is nothing pending.
    setDraftState(DRAFT_SAVED);
    setExportError(
      project.missingImages > 0 ? `有 ${project.missingImages} 張照片已不在這個瀏覽器裡，請重新上傳。` : `已開啟「${project.name}」`
    );
  };

  const startBlankProject = () => {
    replaceCanvas(() => {
      resetEditorState();
      adoptProject(newProjectId(), DEFAULT_PROJECT_NAME);
    });
  };

  const openProject = (id) => {
    if (id === projectIdRef.current) return;
    runProjectTask(async () => {
      if (!(await saveOpenProject())) {
        setExportError(SAVE_FIRST_FAILED);
        return;
      }
      const project = await loadProject(id);
      if (!project) {
        setExportError("找不到這個作品，可能已在其他分頁刪除。");
        return;
      }
      showProject(project);
      if (isMobile) setMobileDrawerOpen(false);
    });
  };

  const createProject = () => {
    runProjectTask(async () => {
      if (!(await saveOpenProject())) {
        setExportError(SAVE_FIRST_FAILED);
        return;
      }
      startBlankProject();
      setExportError("已開新作品，原本的作品留在「我的作品」。");
      if (isMobile) setMobileDrawerOpen(false);
    });
  };

  const copyProject = (id) => {
    runProjectTask(async () => {
      if (id === projectIdRef.current && !(await saveOpenProject())) {
        setExportError(SAVE_FIRST_FAILED);
        return;
      }
      const copyId = await duplicateProject(id);
      setExportError(copyId ? "已複製，複本在「我的作品」。" : "找不到這個作品，可能已在其他分頁刪除。");
    });
  };

  const removeProject = (id) => {
    runProjectTask(async () => {
      const isOpen = id === projectIdRef.current;
      // Nothing of the project being deleted may be written again.
      const resume = isOpen ? pauseAutosave() : null;
      try {
        await deleteProject(id);
      } catch (err) {
        resume?.();
        throw err;
      }
      if (!isOpen) {
        setExportError("已刪除作品。");
        return;
      }
      const [next] = await listProjects();
      const project = next ? await loadProject(next.id) : null;
      if (project) showProject(project);
      else startBlankProject();
      setExportError(project ? `已刪除，改開「${project.name}」。` : "已刪除作品。");
    });
  };

  const confirmRemoveProject = (project) => {
    setConfirmRequest({
      title: `刪除「${project.name}」？`,
      body: "這個作品和它的照片會從這個瀏覽器刪除，無法復原。其他作品不受影響。需要的話，請先匯出作品檔。",
      confirmLabel: "刪除作品",
      onConfirm: () => removeProject(project.id),
    });
  };

  const renameOpenProject = (value) => {
    const name = cleanProjectName(value);
    if (name === projectNameRef.current) return;
    projectNameRef.current = name;
    setProjectName(name);
    const id = projectIdRef.current;
    if (!id) return;
    // A project that has never been saved gets its name with the first save.
    renameProject(id, name)
      .then(refreshProjects)
      .catch((err) => {
        console.error("Failed to rename project:", err);
        setExportError("改名沒有存進去，請再試一次。");
      });
  };

  const clearEverything = () => {
    runProjectTask(async () => {
      const resume = pauseAutosave();
      try {
        await clearAllProjects();
      } catch (err) {
        resume();
        throw err;
      }
      setDraftLoadFailed(false);
      startBlankProject();
      setExportError("已刪除全部作品。");
    });
  };

  const travelHistory = (step) => {
    const target = step(historyRef.current, null)?.snapshot;
    if (!target) return;
    // Stepping across a library change must be able to step back to this library.
    const current = compactSnapshotRefs(captureSnapshot({ includeImages: Array.isArray(target.images) }));
    const result = step(historyRef.current, current);
    coalescerRef.current.reset();
    historyLockRef.current = true;
    applySnapshot(result.snapshot);
    setHistory(result.history);
    setTimeout(() => {
      historyLockRef.current = false;
    }, 0);
  };

  const undo = () => travelHistory(stepBack);
  const redo = () => travelHistory(stepForward);

  const rotationDisplay = selectedSlot
    ? Math.round(normalizeRotation(selectedSlot.rotation || 0))
    : selectedItem
    ? Math.round(normalizeRotation(selectedItem.rotation || 0))
    : 0;

  useEffect(() => {
    const element = containerRef.current;
    const measure = () => {
      if (!element) return;
      const rect = element.getBoundingClientRect();
      setContainerSize(previous => previous.w === rect.width && previous.h === rect.height ? previous : { w: rect.width, h: rect.height });
    };
    const onResize = () => setIsMobile(window.innerWidth <= COMPACT_LAYOUT_MAX_WIDTH);
    const observer = new ResizeObserver(measure);
    if (element) observer.observe(element);
    measure();
    onResize();
    window.addEventListener("resize", onResize);
    return () => { observer.disconnect(); window.removeEventListener("resize", onResize); };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const preventSafariGesture = (e) => {
      e.preventDefault();
    };

    el.addEventListener("gesturestart", preventSafariGesture);
    el.addEventListener("gesturechange", preventSafariGesture);
    el.addEventListener("gestureend", preventSafariGesture);

    return () => {
      el.removeEventListener("gesturestart", preventSafariGesture);
      el.removeEventListener("gesturechange", preventSafariGesture);
      el.removeEventListener("gestureend", preventSafariGesture);
    };
  }, []);

  useEffect(() => {
    const syncModifiers = (e) => {
      setModifiers({
        shift: !!e.shiftKey,
        alt: !!e.altKey,
        ctrlOrMeta: !!(e.ctrlKey || e.metaKey),
      });
    };

    const resetModifiers = () => {
      setModifiers({ shift: false, alt: false, ctrlOrMeta: false });
    };

    window.addEventListener("keydown", syncModifiers);
    window.addEventListener("keyup", syncModifiers);
    window.addEventListener("blur", resetModifiers);

    return () => {
      window.removeEventListener("keydown", syncModifiers);
      window.removeEventListener("keyup", syncModifiers);
      window.removeEventListener("blur", resetModifiers);
    };
  }, []);

  const fitScale = useMemo(() => {
    const pad = isMobile ? 16 : 32;
    const fitWidth = isMobile ? singleW * Math.min(slides, COMPACT_FIT_SLIDES) : canvasW;
    const usableW = Math.max(260, containerSize.w - pad);
    const usableH = Math.max(220, containerSize.h - mobileWorkspaceReserve - pad - (isMobile ? COMPACT_CONTROLS_RESERVE : 0));
    return Math.min(usableW / fitWidth, usableH / canvasH, 1);
  }, [containerSize, canvasW, canvasH, isMobile, mobileWorkspaceReserve, singleW, slides]);

  const displayScale = fitScale * userZoom;
  const mobileVisibleSlideCount = 1;
  const mobileScrollProgress = useMemo(() => {
    if (!isMobile || slides <= mobileVisibleSlideCount) return 0;
    const scaledW = canvasW * displayScale;
    const viewportW = containerSize.w;
    const pad = 10;
    const minX = viewportW - scaledW - pad;
    const maxX = pad;
    const range = maxX - minX;
    if (range <= 0) return 0;
    return clamp((maxX - pan.x) / range, 0, 1);
  }, [canvasW, containerSize.w, displayScale, isMobile, mobileVisibleSlideCount, pan.x, slides]);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  const updateMobileScrollbarPreview = useCallback((nextPan) => {
    if (!mobileScrollbarThumbRef.current || !isMobile || slides <= mobileVisibleSlideCount) return;
    const scaledW = canvasW * displayScale;
    const viewportW = containerSize.w;
    const pad = 10;
    const minX = viewportW - scaledW - pad;
    const maxX = pad;
    const range = maxX - minX;
    const progress = range <= 0 ? 0 : clamp((maxX - nextPan.x) / range, 0, 1);
    const thumbWidth = Math.max(28, (mobileVisibleSlideCount / slides) * 100);
    mobileScrollbarThumbRef.current.style.left = `${(100 - thumbWidth) * progress}%`;
  }, [canvasW, containerSize.w, displayScale, isMobile, mobileVisibleSlideCount, slides]);

  const applyPanPreview = useCallback((nextPan) => {
    panRef.current = nextPan;
    if (panLayerRef.current) {
      panLayerRef.current.style.transform = `translate(${nextPan.x}px, ${nextPan.y}px)`;
    }
    updateMobileScrollbarPreview(nextPan);
  }, [updateMobileScrollbarPreview]);

  const commitPanPreview = useCallback(() => {
    setPan(panRef.current);
  }, []);

  // Two-finger zoom is previewed straight on the DOM and committed to state
  // once on release, so the editor does not re-render on every touch move.
  const applyZoomPreview = (zoom, nextPan) => {
    const scale = fitScale * zoom;
    zoomPreviewRef.current = { zoom, pan: nextPan };
    panRef.current = nextPan;
    if (panLayerRef.current) {
      panLayerRef.current.style.transform = `translate(${nextPan.x}px, ${nextPan.y}px)`;
    }
    if (scaleBoxRef.current) {
      scaleBoxRef.current.style.width = `${canvasW * scale}px`;
      scaleBoxRef.current.style.height = `${canvasH * scale}px`;
      scaleBoxRef.current.style.borderRadius = `${40 * scale}px`;
    }
    if (realSizeRef.current) {
      realSizeRef.current.style.transform = `scale(${scale})`;
    }
  };

  const commitZoomPreview = () => {
    const preview = zoomPreviewRef.current;
    if (!preview) return;
    zoomPreviewRef.current = null;
    setUserZoom(preview.zoom);
    setPan(preview.pan);
  };

  const clampPan = (nextX, nextY, zoom = userZoom) => {
    const scaledW = canvasW * fitScale * zoom;
    const scaledH = canvasH * fitScale * zoom;
    const viewportW = containerSize.w;
    const viewportH = isMobile ? Math.max(220, containerSize.h - mobileWorkspaceReserve) : containerSize.h;
    const pad = isMobile ? 10 : 24;

    const horizontalSlack = Math.max(0, viewportW - scaledW - pad * 2);
    const verticalSlack = Math.max(0, viewportH - scaledH - pad * 2);

    const minX = scaledW + pad * 2 <= viewportW ? pad + horizontalSlack / 2 : viewportW - scaledW - pad;
    const maxX = scaledW + pad * 2 <= viewportW ? pad + horizontalSlack / 2 : pad;

    const centeredY = pad + verticalSlack / 2;
    const mobileFreeUp = isMobile ? Math.max(84, mobileWorkspaceReserve * 0.42) : 0;
    const mobileFreeDown = isMobile ? 42 : 0;
    const minY = scaledH + pad * 2 <= viewportH
      ? centeredY - mobileFreeUp
      : viewportH - scaledH - pad;
    const maxY = scaledH + pad * 2 <= viewportH
      ? centeredY + mobileFreeDown
      : pad;

    return {
      x: clamp(nextX, Math.min(minX, maxX), Math.max(minX, maxX)),
      y: clamp(nextY, Math.min(minY, maxY), Math.max(minY, maxY)),
    };
  };

  useEffect(() => {
    setPan((prev) => clampPan(prev.x, prev.y, userZoom));
  }, [fitScale, containerSize.w, containerSize.h, isMobile, mobileWorkspaceReserve, userZoom]);

  const resetView = () => {
    setUserZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // A slide counts as on screen once more than half of it is visible.
  const scaledSlideW = singleW * displayScale;
  const firstVisibleSlide = clamp(Math.round(-pan.x / scaledSlideW), 0, slides - 1);
  const lastVisibleSlide = clamp(Math.round((containerSize.w - pan.x) / scaledSlideW) - 1, firstVisibleSlide, slides - 1);
  const visibleSlideIndex = clamp(Math.floor((containerSize.w / 2 - pan.x) / (singleW * displayScale)), 0, slides - 1);
  const showSlides = (index = null) => {
    const width = index === null ? canvasW : singleW;
    const availableHeight = Math.max(100, containerSize.h - mobileWorkspaceReserve - 64);
    const scale = Math.min((containerSize.w - 24) / width, availableHeight / canvasH);
    const zoom = clamp(scale / fitScale, MIN_ZOOM, MAX_ZOOM);
    const actualScale = fitScale * zoom;
    const center = index === null ? canvasW / 2 : (index + 0.5) * singleW;
    setUserZoom(zoom);
    setPan(clampPan(containerSize.w / 2 - center * actualScale, 8 + (availableHeight - canvasH * actualScale) / 2, zoom));
  };

  const clearSelection = () => {
    setSelectedId(null);
    setSelectedSlotId(null);  };

  const duplicateSelected = () => {
    if (!selectedItem && !selectedSlot) return;
    pushHistory();

    if (selectedSlot) {
      const detachedSlot = detachSwapSlot(selectedSlot, templateSlots);
      const clone = {
        ...detachedSlot,
        id: uid("slot"),
        x: selectedSlot.x + 32,
        y: selectedSlot.y + 32,
        label: `${getSlotLabel(selectedSlot)} 複本`,
      };
      setTemplateSlots((prev) => [...prev, clone]);
      setLayerOrder((prev) => {
        const order = normalizeLayerOrder(prev, elements, templateSlots);
        const idx = order.findIndex((entry) => entry.kind === "slot" && entry.id === selectedSlot.id);
        const nextEntry = { kind: "slot", id: clone.id };
        if (idx < 0) return [...order, nextEntry];
        return [...order.slice(0, idx + 1), nextEntry, ...order.slice(idx + 1)];
      });
      setSelectedId(null);
      setSelectedSlotId(clone.id);
      return;
    }

    const clone = {
      ...selectedItem,
      id: uid(selectedItem.type),
      x: selectedItem.x + 32,
      y: selectedItem.y + 32,
      isTemplateManaged: false,
    };
    setElements((prev) => [...prev, clone]);
    setLayerOrder((prev) => {
      const order = normalizeLayerOrder(prev, elements, templateSlots);
      const idx = order.findIndex((entry) => entry.kind === "element" && entry.id === selectedItem.id);
      const nextEntry = { kind: "element", id: clone.id };
      if (idx < 0) return [...order, nextEntry];
      return [...order.slice(0, idx + 1), nextEntry, ...order.slice(idx + 1)];
    });
    setSelectedId(clone.id);
    setSelectedSlotId(null);
  };

  const setZoomAroundCenter = (nextZoom) => {
    const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    const viewportCenterX = containerSize.w / 2;
    const viewportCenterY = containerSize.h / 2;

    const oldScale = fitScale * userZoom;
    const newScale = fitScale * zoom;

    const contentX = (viewportCenterX - pan.x) / oldScale;
    const contentY = (viewportCenterY - pan.y) / oldScale;

    let nextPanX = viewportCenterX - contentX * newScale;
    let nextPanY = viewportCenterY - contentY * newScale;

    const clamped = clampPan(nextPanX, nextPanY, zoom);
    setUserZoom(zoom);
    setPan(clamped);
  };

  const zoomIn = () => setZoomAroundCenter(userZoom * 1.2);
  const zoomOut = () => setZoomAroundCenter(userZoom / 1.2);
  const zoom100 = () => {
    const zoom = clamp(1 / fitScale, MIN_ZOOM, MAX_ZOOM);
    setZoomAroundCenter(zoom);
  };
  const fitToScreen = () => resetView();

  const snapGuides = useMemo(() => {
    const vertical = [0, canvasW / 2, canvasW];
    const horizontal = [0, canvasH / 2, canvasH];

    for (let i = 0; i <= slides; i++) vertical.push(i * singleW);
    for (let i = 0; i < slides; i++) vertical.push(i * singleW + singleW / 2);

    return { vertical, horizontal };
  }, [canvasW, canvasH, slides, singleW]);

  const activeGuides = useMemo(() => {
    if (liveGuides.vertical.length || liveGuides.horizontal.length) return liveGuides;
    const target = selectedSlot || selectedItem;
    if (!target) return { vertical: [], horizontal: [] };
    return {
      vertical: target.snapV != null ? [target.snapV] : [],
      horizontal: target.snapH != null ? [target.snapH] : [],
    };
  }, [liveGuides, selectedItem, selectedSlot]);

  const updateElement = (next) => {
    setElements((prev) => prev.map((el) => (el.id === next.id ? next : el)));
  };

  const updateSlot = (next) => {
    next = alignSwapBase(next, singleW, canvasH);
    setTemplateSlots((prev) => {
      const current = prev.find((slot) => slot.id === next.id);
      const swapImageChanged =
        current?.swapGroup &&
        current?.swapSource &&
        ["imageSrc", "imageName", "imageZoom", "imageOffsetX", "imageOffsetY", "imageRotation"].some(key => current[key] !== next[key]);

      return prev.map((slot) => {
        if (slot.id === next.id) return next;
        if (
          swapImageChanged &&
          slot.swapGroup === current.swapGroup &&
          slot.swapSource === current.swapSource
        ) {
          return {
            ...slot,
            imageSrc: next.imageSrc,
            imageName: next.imageName,
            imageZoom: next.imageZoom,
            imageOffsetX: next.imageOffsetX,
            imageOffsetY: next.imageOffsetY,
            imageRotation: next.imageRotation,
            ...(next.imageSrc
              ? null
              : {
                  imageOffsetX: 0,
                  imageOffsetY: 0,
                  imageZoom: 1,
                  imageRotation: 0,
                }),
          };
        }
        return slot;
      });
    });
  };

  const updateLiveGuides = useCallback(
    (next) => {
      const current = liveGuidesRef.current;
      const sameVertical =
        current.vertical.length === next.vertical.length &&
        current.vertical.every((value, index) => value === next.vertical[index]);
      const sameHorizontal =
        current.horizontal.length === next.horizontal.length &&
        current.horizontal.every((value, index) => value === next.horizontal[index]);
      if (sameVertical && sameHorizontal) return;

      const apply = () => {
        liveGuidesRef.current = next;
        setLiveGuides(next);
      };

      if (!isMobile) {
        apply();
        return;
      }

      if (liveGuidesRafRef.current) cancelAnimationFrame(liveGuidesRafRef.current);
      liveGuidesRafRef.current = requestAnimationFrame(() => {
        liveGuidesRafRef.current = null;
        apply();
      });
    },
    [isMobile]
  );

  useEffect(() => {
    updateLiveGuides({ vertical: [], horizontal: [] });
  }, [selectedId, selectedSlotId, updateLiveGuides]);

  useEffect(
    () => () => {
      if (liveGuidesRafRef.current) cancelAnimationFrame(liveGuidesRafRef.current);
    },
    []
  );

  // Edits made from the inspector. A run of changes to the same fields of the
  // same object (typing, dragging a slider or colour) is one undo step.
  const editElement = (next) => {
    const fields = changedKeys(elements.find((el) => el.id === next.id), next);
    if (!fields) return;
    pushHistory(`edit:${next.id}:${fields}`);
    updateElement(next);
  };

  const editSlot = (next) => {
    const fields = changedKeys(templateSlots.find((slot) => slot.id === next.id), next);
    if (!fields) return;
    pushHistory(`edit:${next.id}:${fields}`);
    updateSlot(next);
  };

  const nudgeSelectedSlot = (dxDir, dyDir) => {
    if (!selectedSlot) return;
    pushHistory(`slot-offset:${selectedSlot.id}`);
    updateSlot({
      ...selectedSlot,
      imageOffsetX: (selectedSlot.imageOffsetX || 0) + dxDir * SLOT_NUDGE,
      imageOffsetY: (selectedSlot.imageOffsetY || 0) + dyDir * SLOT_NUDGE,
    });
  };

  const zoomSelectedSlot = (dir) => {
    if (!selectedSlot) return;
    pushHistory(`slot-zoom:${selectedSlot.id}`);
    updateSlot({
      ...selectedSlot,
      imageZoom: clamp((selectedSlot.imageZoom || 1) + dir * SLOT_ZOOM_STEP, 1, 3),
    });
  };

  const updateSelectedBox = (updater, coalesceKey) => {
    const target = selectedSlot || selectedItem;
    if (!target) return;
    pushHistory(coalesceKey && `${coalesceKey}:${target.id}`);
    const next = updater(target);
    if (selectedSlot) updateSlot(next);
    if (selectedItem) updateElement(next);
  };

  const nudgeSelectedBox = (dx, dy) => {
    if (selectedSlot?.swapLayer === "base") {
      pushHistory(`slot-offset:${selectedSlot.id}`);
      updateSlot({...selectedSlot, imageOffsetX: (selectedSlot.imageOffsetX || 0) + dx, imageOffsetY: (selectedSlot.imageOffsetY || 0) + dy});
      return;
    }
    const target = selectedSlot || selectedItem;
    const moved = rotateDelta(dx, dy, target?.rotation || 0);
    updateSelectedBox((target) => ({
      ...target,
      x: (target.x || 0) + moved.dx,
      y: (target.y || 0) + moved.dy,
    }), "nudge");
  };

  // Lines the selection up with the slide under its centre. Edges keep a
  // margin so nothing is pushed flush against the cut.
  const ALIGN_MARGIN = 64;
  const alignSelectedBox = (mode) => {
    const target = selectedSlot || selectedItem;
    if (!target || selectedSlot?.swapLayer === "base") return;
    const node = selectableNodesRef.current.get(`${selectedSlot ? "slot" : "element"}:${target.id}`);
    if (!node) return;
    const box = node.getClientRect({ skipShadow: true, skipStroke: true });
    const slide = clamp(Math.floor((box.x + box.width / 2) / singleW), 0, slides - 1);
    const slideX = slide * singleW;
    const marginX = Math.min(ALIGN_MARGIN, Math.max(0, (singleW - box.width) / 2));
    const marginY = Math.min(ALIGN_MARGIN, Math.max(0, (canvasH - box.height) / 2));
    let dx = 0;
    let dy = 0;
    if (mode === "left") dx = slideX + marginX - box.x;
    if (mode === "center") dx = slideX + (singleW - box.width) / 2 - box.x;
    if (mode === "right") dx = slideX + singleW - marginX - box.width - box.x;
    if (mode === "top") dy = marginY - box.y;
    if (mode === "middle") dy = (canvasH - box.height) / 2 - box.y;
    if (mode === "bottom") dy = canvasH - marginY - box.height - box.y;
    if (!dx && !dy) return;
    updateSelectedBox((current) => ({ ...current, x: (current.x || 0) + dx, y: (current.y || 0) + dy }));
  };

  const scaleSelectedBox = (factor) => {
    if (selectedSlot?.swapLayer === "base") {
      pushHistory(`slot-zoom:${selectedSlot.id}`);
      updateSlot({...selectedSlot, imageZoom: clamp((selectedSlot.imageZoom || 1) * factor, 1, 3)});
      return;
    }
    updateSelectedBox((target) => {
      if (target.type === "text") {
        return {
          ...target,
          fontSize: Math.max(12, (target.fontSize || 40) * factor),
          width: Math.max(120, (target.width || 400) * factor),
        };
      }

      return {
        ...target,
        width: Math.max(selectedSlot ? 80 : 40, (target.width || 120) * factor),
        height: Math.max(selectedSlot ? 80 : 40, (target.height || 120) * factor),
      };
    });
  };

  const setSelectedBoxAspect = (widthRatio, heightRatio) => {
    updateSelectedBox((target) => {
      const width = Math.max(selectedSlot ? 80 : 40, target.width || 240);
      return {
        ...target,
        width,
        height: Math.max(selectedSlot ? 80 : 40, width * (heightRatio / widthRatio)),
      };
    });
  };

  const setSelectedCrop45 = () => {
    const getCurrentSlideFrame = (target, fallbackWidth, fallbackHeight) => {
      const rotation = target.rotation || 0;
      const center = getRotatedGeometry(
        target.x || 0,
        target.y || 0,
        target.width || fallbackWidth,
        target.height || fallbackHeight,
        rotation
      );
      const slideIndex = clamp(Math.floor(center.centerX / singleW), 0, slides - 1);
      return {
        x: slideIndex * singleW,
        y: 0,
        width: singleW,
        height: singleH,
      };
    };

    if (selectedSlot) {
      updateSelectedBox((target) => {
        const frame = getCurrentSlideFrame(target, singleW, singleH);

        return {
          ...target,
          ...frame,
          rotation: 0,
          radius: 0,
          strokeWidth: 0,
          fill: "rgba(255,255,255,0)",
          label: "IG 4:5 圖框",
          imageOffsetX: 0,
          imageOffsetY: 0,
          imageZoom: 1,
          imageRotation: 0,
        };
      });
      return;
    }

    if (selectedItem?.type !== "image") {
      setSelectedBoxAspect(4, 5);
      return;
    }

    pushHistory();
    const frame = getCurrentSlideFrame(selectedItem, selectedItem.width || singleW, selectedItem.height || singleH);
    const slot = createSlot({
      ...frame,
      radius: 0,
      stroke: "#7db2ff",
      strokeWidth: 0,
      fill: "rgba(255,255,255,0)",
      label: "IG 4:5 圖框",
    });
    const nextSlot = {
      ...slot,
      rotation: 0,
      imageSrc: selectedItem.src,
      imageName: selectedItem.name || "照片",
      imageOffsetX: 0,
      imageOffsetY: 0,
      imageZoom: 1,
      imageRotation: 0,
    };

    setTemplateSlots((prev) => [...prev, nextSlot]);
    setElements((prev) => prev.filter((item) => item.id !== selectedItem.id));
    setLayerOrder((prev) => {
      let replaced = false;
      const mapped = normalizeLayerOrder(prev, elements, templateSlots).map((entry) => {
        if (entry.kind === "element" && entry.id === selectedItem.id) {
          replaced = true;
          return { kind: "slot", id: nextSlot.id };
        }
        return entry;
      });
      return replaced ? mapped : [...mapped, { kind: "slot", id: nextSlot.id }];
    });
    setSelectedId(null);
    setSelectedSlotId(nextSlot.id);
  };

  const spanSelectedBoxAcrossTwoSlides = () => {
    if (selectedSlot) {
      updateSelectedBox((target) => {
        const center = getRotatedGeometry(
          target.x || 0,
          target.y || 0,
          target.width || singleW,
          target.height || singleH,
          target.rotation || 0
        );
        const spanCount = slides > 1 ? 2 : 1;
        const startIndex = clamp(Math.floor(center.centerX / singleW), 0, Math.max(0, slides - spanCount));

        return {
          ...target,
          x: startIndex * singleW,
          y: 0,
          width: singleW * spanCount,
          height: singleH,
          rotation: 0,
          radius: 0,
          strokeWidth: 0,
          fill: "rgba(255,255,255,0)",
          label: spanCount === 2 ? "跨兩張輪播圖框" : "IG 4:5 圖框",
          imageOffsetX: 0,
          imageOffsetY: 0,
          imageZoom: 1,
        };
      });
      return;
    }

    updateSelectedBox((target) => {
      const nextWidth = singleW * 2;
      const currentWidth = Math.max(selectedSlot ? 80 : 40, target.width || nextWidth);
      const currentHeight = Math.max(
        selectedSlot ? 80 : 40,
        target.height || target.fontSize * 1.6 || currentWidth
      );
      const nextHeight = nextWidth * (currentHeight / currentWidth);
      const rotation = target.rotation || 0;
      const center = getRotatedGeometry(
        target.x || 0,
        target.y || 0,
        currentWidth,
        currentHeight,
        rotation
      );
      const rad = (rotation * Math.PI) / 180;

      return {
        ...target,
        x: center.centerX - (nextWidth / 2) * Math.cos(rad) + (nextHeight / 2) * Math.sin(rad),
        y: center.centerY - (nextWidth / 2) * Math.sin(rad) - (nextHeight / 2) * Math.cos(rad),
        width: nextWidth,
        height: nextHeight,
      };
    });
  };

  const rotateSelectedBox90 = () => {
    if (selectedSlot?.imageSrc) {
      updateSelectedBox((target) => ({
        ...target,
        imageRotation: normalizeRotation((target.imageRotation || 0) + 90),
        imageOffsetX: 0,
        imageOffsetY: 0,
        imageZoom: 1,
      }));
      return;
    }

    updateSelectedBox((target) => {
      const width = target.width || 240;
      const height = target.height || target.fontSize * 1.6 || 240;
      const currentRotation = target.rotation || 0;
      const nextRotation = normalizeRotation(currentRotation + 90);
      const center = getRotatedGeometry(target.x || 0, target.y || 0, width, height, currentRotation);
      const rad = (nextRotation * Math.PI) / 180;

      return {
        ...target,
        x: center.centerX - (width / 2) * Math.cos(rad) + (height / 2) * Math.sin(rad),
        y: center.centerY - (width / 2) * Math.sin(rad) - (height / 2) * Math.cos(rad),
        rotation: nextRotation,
      };
    });
  };

  const clearSelectedSlotImage = () => {
    if (!selectedSlot) return;
    updateSlot({
      ...selectedSlot,
      imageSrc: null,
      imageName: null,
      imageOffsetX: 0,
      imageOffsetY: 0,
      imageZoom: 1,
      imageRotation: 0,
    });
  };

  const applySelectionPinch = (ratio, angleDelta, midpoint) => {
    const gesture = gestureRef.current;
    const start = gesture.pinchStartObject;
    if (!start) return;
    const movement = {x: (midpoint.x - gesture.pinchCenter.x) / gesture.pinchScale,
      y: (midpoint.y - gesture.pinchCenter.y) / gesture.pinchScale};
    if (gesture.pinchTargetType === "slot" && start.imageSrc) {
      const zoom = clamp((start.imageZoom || 1) * ratio, 1, 3);
      const local = toLocalVector({x: gesture.pinchPoint.x - start.x, y: gesture.pinchPoint.y - start.y}, start.rotation || 0);
      const pivot = {x: local.x - start.width / 2, y: local.y - start.height / 2};
      const offset = pinchPosition({x: start.imageOffsetX || 0, y: start.imageOffsetY || 0}, pivot,
        toLocalVector(movement, start.rotation || 0), zoom / (start.imageZoom || 1), angleDelta);
      const next = {...start, imageZoom: zoom, imageRotation: normalizeRotation((start.imageRotation || 0) + angleDelta),
        imageOffsetX: offset.x, imageOffsetY: offset.y};
      gesture.pinchLastObject = next;
      updateSlot(next);
    } else {
      const minimum = gesture.pinchTargetType === "slot" ? 80 : 40;
      const scale = Math.max(ratio, minimum / start.width, minimum / start.height);
      const position = pinchPosition(start, gesture.pinchPoint, movement, scale, angleDelta);
      const next = {...start, ...position, width: start.width * scale, height: start.height * scale,
        rotation: normalizeRotation((start.rotation || 0) + angleDelta)};
      gesture.pinchLastObject = next;
      if (gesture.pinchTargetType === "slot") updateSlot(next);
      else updateElement(next);
    }
  };

  const applySelectionPinchLatest = useLatestCallback(applySelectionPinch);

  const canPinchSelectedObject =
    !!selectedSlot || !!(selectedItem && (selectedItem.type === "image" || selectedItem.type === "sticker"));


  const addImageToCanvas = (img) => {
    pushHistory();

    if (selectedSlotId) {
      const targetSlot = templateSlots.find((slot) => slot.id === selectedSlotId);
      const isSwapSlot = targetSlot?.swapGroup && targetSlot?.swapSource;
      const nextSwapTarget = isSwapSlot
        ? templateSlots.find(
            (slot) =>
              slot.swapGroup === targetSlot.swapGroup &&
              slot.swapSource !== targetSlot.swapSource &&
              slot.swapLayer === "base" &&
              !slot.imageSrc
          ) ||
          templateSlots.find(
            (slot) =>
              slot.swapLayer === "base" &&
              !slot.imageSrc &&
              slot.swapGroup !== targetSlot.swapGroup
          )
        : null;

      setTemplateSlots((prev) =>
        prev.map((slot) =>
          slot.id === selectedSlotId ||
          (isSwapSlot &&
            slot.swapGroup === targetSlot.swapGroup &&
            slot.swapSource === targetSlot.swapSource)
            ? {
                ...slot,
                imageSrc: img.src,
                imageName: img.name,
                imageOffsetX: 0,
                imageOffsetY: 0,
                imageZoom: 1,
                imageRotation: 0,
              }
            : slot
        )
      );
      if (nextSwapTarget) setSelectedSlotId(nextSwapTarget.id);
      if (isMobile) setMobileDrawerOpen(false);
      return;
    }

    const currentSlide = clamp(Math.floor((containerSize.w / 2 - pan.x) / (singleW * displayScale)), 0, slides - 1);
    const item = createFreePhoto(img, currentSlide);
    setElements((prev) => [...prev, item]);
    setLayerOrder((prev) => [...normalizeLayerOrder(prev, elements, templateSlots), { kind: "element", id: item.id }]);
    setSelectedId(item.id);
    setSelectedSlotId(null);
    if (isMobile) { setMobileDrawerOpen(false); showSlides(currentSlide); }
  };

  // A photo laid freely on the canvas, centred on slide `slideIndex`.
  const createFreePhoto = (img, slideIndex) => {
    const ratio = img.width / img.height || 1;
    const targetW = Math.min(singleW * 0.8, canvasH * 0.72 * ratio);
    const targetH = targetW / ratio;
    return {
      id: uid("img"),
      type: "image",
      src: img.src,
      x: slideIndex * singleW + (singleW - targetW) / 2,
      y: Math.max(20, canvasH / 2 - targetH / 2),
      width: targetW,
      height: targetH,
      rotation: 0,
      opacity: 1,
      radius: 0,
      shadow: 0,
      borderWidth: 0,
      borderColor: "#ffffff",
      sourceAspect: ratio,
      isTemplateManaged: false,
    };
  };

  const onUploadFiles = async (e) => {
    const input = e.target;
    await importImageFiles(Array.from(input.files || []));
    input.value = "";
  };

  // Decodes a photo file into a library entry: shrunk to the working size,
  // with a thumbnail. Cut-outs and logos keep their transparency; photos are
  // stored as JPEG.
  const prepareImageAsset = async (file, maxDimension = isMobile ? MAX_IMAGE_DIMENSION_MOBILE : MAX_IMAGE_DIMENSION_DESKTOP) => {
    if (file.size > MAX_IMAGE_FILE_BYTES) throw new Error("File too large");
    const img = await loadImageFile(file);
    try {
      const mime = hasTransparency(img) ? "image/png" : "image/jpeg";
      const working = resizeImageSource(img, maxDimension, mime, isMobile ? 0.82 : 0.86);
      const thumb = resizeImageSource(img, 260, mime, 0.72);
      return {
        id: uid("asset"),
        name: file.name,
        src: working.src,
        thumbSrc: thumb.src,
        width: working.width,
        height: working.height,
        mediaType: "image",
      };
    } finally {
      img.close?.();
    }
  };

  // Shared by the file picker, drag-and-drop and paste.
  const importImageFiles = async (files) => {
    if (!files.length) return;
    const maxDimension = isMobile ? MAX_IMAGE_DIMENSION_MOBILE : MAX_IMAGE_DIMENSION_DESKTOP;
    let done = 0;
    const progress = () => setExportError(`正在載入照片 ${done}/${files.length}…`);
    progress();
    // Two at a time: decoding a whole camera roll at once can crash a phone tab.
    const next = await mapLimited(files, 2, async (file) => {
      try {
        return await prepareImageAsset(file, maxDimension);
      } catch (err) {
        console.error("Failed to import image:", err);
        return null;
      } finally {
        done += 1;
        progress();
      }
    });
    // Loading took a while: finish against the editor as it is now, not as it
    // was when the files were picked.
    finishImportRef.current(next.filter(Boolean), files.length);
  };

  // Adds the loaded photos to the library, drops them into the empty frames
  // on screen (one undo step), and says what happened. While a frame that
  // already has a photo is picked, nothing is placed: the person is working on
  // that frame, and the photos only join the library.
  const finishImport = (imported, total) => {
    const failed = total - imported.length;
    const failedMessage = failed ? `${failed} 張無法讀取，請改用 50MB 以內的 JPG 或 PNG。` : "";
    if (!imported.length) {
      setExportError(failedMessage);
      return;
    }
    setImages((prev) => [...imported, ...prev]);

    const filledFramePicked = Boolean(templateSlots.find((slot) => slot.id === selectedSlotId)?.imageSrc);
    const targets = filledFramePicked
      ? []
      : listEmptyFrameTargets(templateSlots, {
          singleW,
          slides,
          firstSlide: firstVisibleSlide,
          lastSlide: lastVisibleSlide,
          selectedSlotId,
        });
    const placed = Math.min(targets.length, imported.length);
    if (placed) {
      pushHistory();
      const photoBySlotId = new Map();
      targets.slice(0, placed).forEach((target, index) => {
        target.slotIds.forEach((id) => photoBySlotId.set(id, imported[index]));
      });
      setTemplateSlots((prev) =>
        prev.map((slot) => {
          const photo = photoBySlotId.get(slot.id);
          return photo
            ? { ...slot, imageSrc: photo.src, imageName: photo.name, imageOffsetX: 0, imageOffsetY: 0, imageZoom: 1, imageRotation: 0 }
            : slot;
        })
      );
      // The frame that was waiting for a photo has one now.
      if (selectedSlotId && photoBySlotId.has(selectedSlotId)) setSelectedSlotId(null);
    }

    const added = `已加入 ${imported.length} 張照片`;
    let message;
    if (placed) message = `${added}，${placed} 張放進了空圖框。`;
    else if (isMobile && !filledFramePicked) message = `${added}。點照片加到第 ${visibleSlideIndex + 1} 張。`;
    else message = `${added}。`;
    setExportError(`${message}${failedMessage}`);
    setUndoableMessage(placed ? `${message}${failedMessage}` : "");

    if (!isMobile) openSideTab("assets");
    else if (!placed) {
      setMobileTab("assets");
      setMobileDrawerOpen(true);
    } else if (mobileTab === "assets") {
      // Out of the way, so the filled frames can be seen.
      setMobileDrawerOpen(false);
    }
  };
  const finishImportRef = useRef(finishImport);
  finishImportRef.current = finishImport;

  const removeAsset = (asset) => {
    const usedByElements = elements.filter((el) => el.src === asset.src).length;
    const usedBySlots = templateSlots.filter((slot) => slot.imageSrc === asset.src).length;
    const used = usedByElements + usedBySlots;
    setConfirmRequest({
      title: "移除這張照片？",
      body: used
        ? `照片會從照片庫移除，也會從畫布上用到它的 ${used} 個地方移除。之後可以用復原救回。`
        : "照片會從照片庫移除。之後可以用復原救回。",
      confirmLabel: "移除照片",
      onConfirm: () => {
        pushHistory(null, { withImages: true });
        const removedIds = new Set(elements.filter((el) => el.src === asset.src).map((el) => el.id));
        setImages((prev) => prev.filter((img) => img.id !== asset.id));
        setElements((prev) => prev.filter((el) => !removedIds.has(el.id)));
        setLayerOrder((prev) => prev.filter((entry) => !(entry.kind === "element" && removedIds.has(entry.id))));
        setTemplateSlots((prev) =>
          prev.map((slot) =>
            slot.imageSrc === asset.src
              ? { ...slot, imageSrc: null, imageName: null, imageZoom: 1, imageOffsetX: 0, imageOffsetY: 0, imageRotation: 0 }
              : slot
          )
        );
        clearSelection();
      },
    });
  };
  const importImageFilesRef = useRef(importImageFiles);
  importImageFilesRef.current = importImageFiles;

  // Pasting an image anywhere outside a text field adds it to the photos.
  useEffect(() => {
    const onPaste = (event) => {
      if (!activeRef.current) return;
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea") return;
      const files = Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith("image/"));
      if (!files.length) return;
      event.preventDefault();
      importImageFilesRef.current(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  // 放進切圖: a photo from 修圖 goes into the first empty frame of the slide
  // being looked at, or lies on it as a free photo; either way it is picked
  // and the toast says where it went (one undo step).
  const placeIncomingPhoto = (asset) => {
    pushHistory(null, { withImages: true });
    setImages((prev) => [asset, ...prev]);
    const slideIndex = visibleSlideIndex;
    const [target] = listEmptyFrameTargets(templateSlots, { singleW, slides, firstSlide: slideIndex });
    if (target) {
      const ids = new Set(target.slotIds);
      setTemplateSlots((prev) =>
        prev.map((slot) =>
          ids.has(slot.id)
            ? { ...slot, imageSrc: asset.src, imageName: asset.name, imageOffsetX: 0, imageOffsetY: 0, imageZoom: 1, imageRotation: 0 }
            : slot
        )
      );
      setSelectedSlotId(target.slotIds[0]);
      setSelectedId(null);
    } else {
      const item = createFreePhoto(asset, slideIndex);
      setElements((prev) => [...prev, item]);
      setLayerOrder((prev) => [...normalizeLayerOrder(prev, elements, templateSlots), { kind: "element", id: item.id }]);
      setSelectedId(item.id);
      setSelectedSlotId(null);
    }
    if (isMobile) {
      setMobileDrawerOpen(false);
      showSlides(slideIndex);
    }
    const message = `已放進第 ${slideIndex + 1} 張。`;
    setExportError(message);
    setUndoableMessage(message);
  };

  // 套用: the photo edited in 修圖 takes the place of the one it was made from.
  // The frame, its position and what it shows stay as they were; the original
  // stays in the library, and one undo puts it back.
  const applyEditedPhoto = (asset, target) => {
    const found = findEditTarget({ slots: templateSlots, elements, projectId: projectIdRef.current }, target);
    if (!found) {
      // The frame or photo was deleted, or another work was opened meanwhile.
      setImages((prev) => [asset, ...prev]);
      setExportError("原本的位置已經不在了，修好的照片放進了照片庫。");
      setUndoableMessage("");
      return;
    }
    pushHistory(null, { withImages: true });
    setImages((prev) => [asset, ...prev]);
    // The edited photo carries its own colour now, so an old 照片調整 tint is
    // dropped rather than laid over it again.
    if (found.kind === "slot") {
      const ids = new Set(framesSharingPhoto(templateSlots, found.item));
      setTemplateSlots((prev) => prev.map((slot) => (ids.has(slot.id) ? { ...slot, imageSrc: asset.src, imageName: asset.name, imageAdjust: null } : slot)));
      setSelectedSlotId(found.item.id);
      setSelectedId(null);
    } else {
      const aspect = asset.width / asset.height;
      setElements((prev) => prev.map((item) => (item.id === found.item.id ? { ...refitFreePhoto(item, aspect), src: asset.src, adjust: null } : item)));
      setSelectedId(found.item.id);
      setSelectedSlotId(null);
    }
    const message = "已套用，按復原可以換回原圖。";
    setExportError(message);
    setUndoableMessage(message);
  };
  const placeIncomingPhotoRef = useRef(placeIncomingPhoto);
  placeIncomingPhotoRef.current = placeIncomingPhoto;
  const applyEditedPhotoRef = useRef(applyEditedPhoto);
  applyEditedPhotoRef.current = applyEditedPhoto;

  // While no work is open (the stored one could not be read) a photo sent
  // from 修圖 waits: the notice says so, or it would look lost.
  const [waitingPhotos, setWaitingPhotos] = useState(0);
  useEffect(() => {
    if (projectId) {
      setWaitingPhotos(0);
      return undefined;
    }
    const count = () => setWaitingPhotos(pendingImageCount());
    count();
    return subscribeHandoff(count);
  }, [projectId]);

  // Photos from 修圖 wait until a work is open, so they never land on the
  // empty editor that is about to be replaced by the stored work.
  useEffect(() => {
    if (!projectId) return undefined;
    const toFile = ({ blob, name }) => new File([blob], name, { type: blob.type });
    const failed = (err) => {
      console.error("Failed to take a photo from 修圖:", err);
      setExportError("修好的照片讀不到，請回修圖再試一次。");
    };
    const receivePlaced = async () => {
      for (const entry of takePendingImages()) {
        try {
          placeIncomingPhotoRef.current(await prepareImageAsset(toFile(entry)));
        } catch (err) {
          failed(err);
        }
      }
    };
    const receiveEdits = async () => {
      for (const entry of takeEditResults()) {
        try {
          applyEditedPhotoRef.current(await prepareImageAsset(toFile(entry)), entry.target);
        } catch (err) {
          failed(err);
        }
      }
    };
    receivePlaced();
    receiveEdits();
    const stopPlaced = subscribeHandoff(receivePlaced);
    const stopEdits = subscribeEditResults(receiveEdits);
    return () => {
      stopPlaced();
      stopEdits();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // 修這張: the picked photo goes to 修圖 with the place it came from. The
  // button that led there is out of reach while this page is put away, so on
  // the way back (取消 or 套用) focus returns to it: the photo is still the
  // selection, so its 修這張 is still there. Without it, the canvas.
  const returnFromEditRef = useRef(false);
  useEffect(() => {
    if (!active || !returnFromEditRef.current) return undefined;
    returnFromEditRef.current = false;
    const frame = requestAnimationFrame(() => {
      const page = stageRef.current?.container().closest(".app");
      (page?.querySelector("[data-retouch-entry]") || page?.querySelector(".canvas-viewport"))?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  const editSelectedPhoto = async () => {
    const slot = selectedSlot?.imageSrc ? selectedSlot : null;
    const item = !slot && selectedItem?.type === "image" ? selectedItem : null;
    const src = slot?.imageSrc || item?.src;
    if (!src) return;
    const name = slot?.imageName || images.find((img) => img.src === src)?.name || "photo.jpg";
    try {
      const blob = await (await fetch(src)).blob();
      requestEdit({ blob, name, target: { kind: slot ? "slot" : "element", id: (slot || item).id, projectId: projectIdRef.current } });
      returnFromEditRef.current = true;
      setMobileDrawerOpen(false);
      window.location.hash = "#/retouch";
    } catch (err) {
      console.error("Failed to open the photo in 修圖:", err);
      setExportError("這張照片讀不到，請重新上傳後再試一次。");
    }
  };

  const dragHasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
  const fileDropHandlers = {
    onDragOver: (event) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setIsFileDragOver(true);
    },
    onDragLeave: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setIsFileDragOver(false);
    },
    onDrop: (event) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      setIsFileDragOver(false);
      importImageFiles(Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith("image/")));
    },
  };

  const addText = () => {
    pushHistory();

    const item = {
      id: uid("text"),
      type: "text",
      text: "你的故事",
      x: visibleSlideIndex * singleW + 80,
      y: 80,
      width: 420,
      fontSize: 64,
      fontStyle: "bold",
      fontFamily: "Inter, system-ui, sans-serif",
      fill: "#2b2622",
      lineHeight: 1.2,
      align: "left",
      opacity: 1,
      isTemplateManaged: false,
    };
    
    setElements((prev) => [...prev, item]);
    setLayerOrder((prev) => [...normalizeLayerOrder(prev, elements, templateSlots), { kind: "element", id: item.id }]);
    setSelectedId(item.id);
    setSelectedSlotId(null);

    if (isMobile) {
      showSlides(visibleSlideIndex);
      setMobileTab("edit");
      setMobileDrawerOpen(true);
    }
  };

  const addFrame = () => {
    pushHistory();

    const frameW = Math.min(singleW * 0.72, canvasW * 0.42);
    const frameH = frameW * 1.25;
    const slot = createSlot({
      x: visibleSlideIndex * singleW + (singleW - frameW) / 2,
      y: Math.max(32, canvasH / 2 - frameH / 2),
      width: frameW,
      height: frameH,
      radius: 24,
      stroke: "#ffffff",
      strokeWidth: 8,
      fill: "rgba(255,255,255,0.08)",
      label: "自訂圖框",
    });

    setTemplateSlots((prev) => [...prev, slot]);
    setLayerOrder((prev) => [...normalizeLayerOrder(prev, elements, templateSlots), { kind: "slot", id: slot.id }]);
    setSelectedId(null);
    setSelectedSlotId(slot.id);
    if (isMobile) { setMobileDrawerOpen(false); showSlides(visibleSlideIndex); }
  };

  const addSticker = (type, packSticker = null) => {
    pushHistory();

    const base = {
      id: uid("sticker"),
      type: "sticker",
      stickerType: type,
      x: visibleSlideIndex * singleW + 120,
      y: 120,
      rotation: type === "tape" ? -8 : 0,
      opacity: 1,
      fill: type === "star" ? "#ffea73" : type === "circle" ? "#ffffff" : "#ead788",
      isTemplateManaged: false,
    };

    let item = base;
    if (type === "tape") item = { ...base, width: 180, height: 54 };
    if (type === "circle") item = { ...base, width: 90, height: 90 };
    if (type === "star") item = { ...base, width: 110, height: 110 };
    if (type === "heart") item = { ...base, width: 110, height: 100 };
    if (type === "diamond") item = { ...base, width: 100, height: 100 };
    if (type === "triangle") item = { ...base, width: 110, height: 100 };
    if (type === "spark") item = { ...base, width: 110, height: 110 };
    if (type === "pack" && packSticker) {
      // Longest side 300, the other follows the artwork's own proportions.
      const [vw, vh] = packSticker.sticker.viewBox;
      const scale = 300 / Math.max(vw, vh);
      item = {
        ...base,
        packId: packSticker.packId,
        stickerId: packSticker.sticker.id,
        fill: packSticker.sticker.color,
        width: Math.max(1, Math.round(vw * scale)),
        height: Math.max(1, Math.round(vh * scale)),
      };
    }

    setElements((prev) => [...prev, item]);
    setLayerOrder((prev) => [...normalizeLayerOrder(prev, elements, templateSlots), { kind: "element", id: item.id }]);
    setSelectedId(item.id);
    setSelectedSlotId(null);
    if (isMobile) { setMobileDrawerOpen(false); showSlides(visibleSlideIndex); }
  };

  const removeSelected = () => {
    pushHistory();

    if (selectedSlotId) {
      setTemplateSlots((prev) => prev.filter((slot) => slot.id !== selectedSlotId).map(slot =>
        selectedSlot?.swapLayer === "base" && slot.swapLayer === "overlay" && slot.swapGroup === selectedSlot.swapGroup && slot.swapSource === selectedSlot.swapSource
          ? detachSwapSlot(slot, prev) : slot
      ));
      setLayerOrder((prev) =>
        prev.filter((entry) => !(entry.kind === "slot" && entry.id === selectedSlotId))
      );
      setSelectedSlotId(null);
      return;
    }

    if (!selectedId) return;
    setElements((prev) => prev.filter((el) => el.id !== selectedId));
    setLayerOrder((prev) =>
      prev.filter((entry) => !(entry.kind === "element" && entry.id === selectedId))
    );
    setSelectedId(null);
  };

  // Downloads the fonts the texts use, only the slices their characters
  // need, whenever a text, its font or its weight changes (also after
  // opening a project made on another device).
  const neededFonts = useMemo(() => fontRequests(elements), [elements]);
  const neededFontsRef = useRef(neededFonts);
  neededFontsRef.current = neededFonts;
  const neededFontsKey = neededFonts.map((request) => `${request.key}:${request.text}`).join("|");
  useEffect(() => {
    const setStatus = (key, state) =>
      setFontStatus((prev) => (prev[key] === state ? prev : { ...prev, [key]: state }));
    for (const request of neededFontsRef.current) {
      // A face that is already there stays "ready" while new characters
      // arrive, so typing does not flash a loading line.
      setFontStatus((prev) => (prev[request.key] === "ready" || prev[request.key] === "loading" ? prev : { ...prev, [request.key]: "loading" }));
      loadFontRequest(request).then(
        (loaded) => {
          setStatus(request.key, "ready");
          if (loaded) setFontEpoch((epoch) => epoch + 1);
        },
        (error) => {
          console.warn("Font failed to load:", error);
          setStatus(request.key, "error");
        },
      );
    }
  }, [neededFontsKey, fontRetry]);
  const retryFonts = useCallback(() => {
    setFontStatus({});
    setFontRetry((count) => count + 1);
  }, []);

  // Pack stickers are named after their artwork once the pack has loaded; the
  // packs a project uses are fetched when it opens so the list can show them.
  const stickerPacksVersion = useStickerPacksVersion();
  const usedStickerPackIds = useMemo(
    () => [...new Set(elements.filter((item) => item.type === "sticker" && item.stickerType === "pack" && getPackInfo(item.packId)).map((item) => item.packId))],
    [elements]
  );
  useEffect(() => {
    usedStickerPackIds.forEach((packId) => {
      if (!getLoadedStickerPack(packId)) loadStickerPack(packId).catch(() => {});
    });
  }, [usedStickerPackIds]);
  const layerRows = useMemo(
    () =>
      describeLayers(visibleLayerOrder, elements, templateSlots, {
        singleW,
        slides,
        stickerName: (item) => findPackSticker(getLoadedStickerPack(item.packId), item.stickerId)?.name || null,
      }),
    [visibleLayerOrder, elements, templateSlots, singleW, slides, stickerPacksVersion]
  );
  const selectedLayerKey = selectedSlotId ? `slot:${selectedSlotId}` : selectedId ? `element:${selectedId}` : null;

  const reorderLayers = (reorder) => {
    const next = reorder(visibleLayerOrder);
    if (next === visibleLayerOrder) return;
    pushHistory();
    setLayerOrder(next);
  };

  const moveSelectedLayer = (target) => {
    const kind = selectedSlotId ? "slot" : "element";
    const id = selectedSlotId || selectedId;
    if (id) reorderLayers((order) => moveLayer(order, kind, id, target));
  };

  const dropLayerOnto = (from, onto) =>
    reorderLayers((order) => moveLayerOnto(order, from.kind, from.id, onto.kind, onto.id));

  const selectLayer = (row) => {
    setSelectedSlotId(row.kind === "slot" ? row.id : null);
    setSelectedId(row.kind === "element" ? row.id : null);
    // On a phone only one slide fits, so bring the layer's slide into view.
    // The desktop view already shows the whole strip and is left alone.
    if (isMobile && row.page - 1 !== visibleSlideIndex) showSlides(row.page - 1);
  };

  // Hiding or locking takes the object out of reach, so it is deselected too.
  const toggleLayerFlag = (row, flag) => {
    pushHistory();
    const flip = (object) => (object.id === row.id ? { ...object, [flag]: !object[flag] } : object);
    if (row.kind === "slot") setTemplateSlots((prev) => prev.map(flip));
    else setElements((prev) => prev.map(flip));
    if (!row[flag] && `${row.kind}:${row.id}` === selectedLayerKey) clearSelection();
  };

  const bringForward = () => {
    if (!selectedId) return;
    pushHistory();
    setLayerOrder(() => {
      const arr = [...visibleLayerOrder];
      const idx = arr.findIndex((entry) => entry.kind === "element" && entry.id === selectedId);
      if (idx < 0 || idx === arr.length - 1) return arr;
      [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
      return arr;
    });
  };

  const sendBackward = () => {
    if (!selectedId) return;
    pushHistory();
    setLayerOrder(() => {
      const arr = [...visibleLayerOrder];
      const idx = arr.findIndex((entry) => entry.kind === "element" && entry.id === selectedId);
      if (idx <= 0) return arr;
      [arr[idx], arr[idx - 1]] = [arr[idx - 1], arr[idx]];
      return arr;
    });
  };

  const bringForwardSlot = () => {
    if (!selectedSlotId) return;
    pushHistory();
    setLayerOrder(() => {
      const arr = [...visibleLayerOrder];
      const idx = arr.findIndex((entry) => entry.kind === "slot" && entry.id === selectedSlotId);
      if (idx < 0 || idx === arr.length - 1) return arr;
      [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
      return arr;
    });
  };

  const sendBackwardSlot = () => {
    if (!selectedSlotId) return;
    pushHistory();
    setLayerOrder(() => {
      const arr = [...visibleLayerOrder];
      const idx = arr.findIndex((entry) => entry.kind === "slot" && entry.id === selectedSlotId);
      if (idx <= 0) return arr;
      [arr[idx], arr[idx - 1]] = [arr[idx - 1], arr[idx]];
      return arr;
    });
  };

  // Rebuilds the layout for a template, ratio and slide count, keeping what the
  // person made: photos move to the new frames in order, their own objects and
  // frames stay, and (for the same template) edited template text is kept.
  const applyLayout = (id, nextRatioKey, nextSlides, { sameTemplate = false } = {}) => {
    const nextW = RATIOS[nextRatioKey].w;
    const nextH = RATIOS[nextRatioKey].h;
    const keep = (items) => scaleItemsY(items, canvasH, nextH).filter((item) => (item.x || 0) < nextW * nextSlides);
    const nextFree = keep(elements.filter((el) => !el.isTemplateManaged));
    const nextCustom = keep(templateSlots.filter(isCustomSlot));

    const built = id === "blank" ? { slots: [], elements: [] } : buildTemplateLayout(id, nextW, nextH, nextSlides);
    const nextSlots = carrySlotPhotos(templateSlots.filter((slot) => !isCustomSlot(slot)), built.slots);
    const nextManaged = sameTemplate
      ? carryManagedText(elements.filter((el) => el.isTemplateManaged), built.elements)
      : built.elements;

    setTemplateSlots([...nextSlots, ...nextCustom]);
    setElements([...nextFree, ...nextManaged]);
    // The template sits underneath; the person's own objects keep their order on top.
    setLayerOrder([
      ...nextSlots.map((slot) => ({ kind: "slot", id: slot.id })),
      ...nextManaged.map((item) => ({ kind: "element", id: item.id })),
      ...normalizeLayerOrder(layerOrder, nextFree, nextCustom),
    ]);
    clearSelection();
  };

  const applyTemplate = (id) => {
    pushHistory();
    // A short fade so the new layout arrives instead of snapping in.
    if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      realSizeRef.current?.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
    }
    setTemplateId(id);
    applyLayout(id, ratioKey, slides, { sameTemplate: id === templateId });
  };

  const runExport = async (render) => {
    // Commit the clean render before reading pixels; RAF alone does not
    // guarantee that React and Konva's queued redraw have both completed.
    flushSync(() => {
      setIsExporting(true);
      setExportError("");
      setExportFailed(false);
      setExportFailMessage("");
    });
    try {
      // A text drawn before its font arrives would come out in a fallback
      // font, so the export waits and refuses rather than guessing.
      const { missing, changed } = await waitForFontRequests(fontRequests(elements));
      if (missing.length) {
        setExportFailMessage(
          `字型「${missing.map((font) => font.label).join("、")}」還沒下載完成，輸出會變成替代字型。請確認網路連線後重試，或把文字改成裝置字型。`
        );
        setExportFailed(true);
        return [];
      }
      if (changed) flushSync(() => setFontEpoch((epoch) => epoch + 1));
      // A sticker from a pack that has not arrived would be missing from the
      // picture. Loading it re-renders the shape (it listens for the pack).
      const stickerPackIds = elements
        .filter((item) => item.type === "sticker" && item.stickerType === "pack" && !item.hidden && getPackInfo(item.packId))
        .map((item) => item.packId);
      const missingPacks = await waitForStickerPacks(stickerPackIds);
      if (missingPacks.length) {
        setExportFailMessage(
          `貼紙包「${missingPacks.map((id) => getPackInfo(id)?.name || id).join("、")}」沒有載入成功，請確認網路連線後重試。`
        );
        setExportFailed(true);
        return [];
      }
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const stage = stageRef.current;
      if (!stage) throw new Error("Canvas unavailable");
      stage.draw();
      return await render(stage);
    } catch (error) {
      console.error("Export failed:", error);
      // Shown inside the export panel, which covers the toast and the top bar.
      setExportFailed(true);
      return [];
    } finally {
      flushSync(() => {
        setIsExporting(false);
      });
      stageRef.current?.draw();
    }
  };

  const allSlideIndices = () => Array.from({ length: slides }, (_, index) => index);
  // Previews are small thumbnails; every download is rendered on demand at the
  // chosen size and format, so no full-size image is held in memory in between.
  const PREVIEW_PIXEL_RATIO = 0.4;
  const exportPreviews = () =>
    runExport((stage) => renderSlidePreviews(stage, allSlideIndices(), { singleW, singleH, pixelRatio: PREVIEW_PIXEL_RATIO }));
  const exportSlideBlobs = (indices) =>
    runExport((stage) => renderSlideBlobs(stage, indices, { singleW, singleH, pixelRatio: exportScale, format: exportFormat }));
  const exportSlideBlob = async (index) => (await exportSlideBlobs([index]))[0] || null;

  const refreshPreviews = async () => {
    const data = await exportPreviews();
    if (!data.length) return;
    setPreviews(data);
    setPreviewsStale(false);
  };

  const handleOutput = async () => {
    if (isExporting) return;
    clearSelection();
    if (isMobile) {
      setMobileTab("export");
      setMobileDrawerOpen(true);
    } else {
      setExportDialogOpen(true);
    }
    await refreshPreviews();
  };

  const openSaveFallback = (blob, filename) => {
    setSaveFallback((prev) => {
      if (prev) URL.revokeObjectURL(prev.src);
      return { src: URL.createObjectURL(blob), blob, filename };
    });
  };

  const closeSaveFallback = () => {
    setSaveFallback((prev) => {
      if (prev) URL.revokeObjectURL(prev.src);
      return null;
    });
  };

  const shareBlobToIOS = async (blob, filename) => {
    try {
      const file = new File([blob], filename, { type: blob.type || "image/png" });

      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename,
          text: "輸出的輪播切圖",
        });
        return;
      }

      openSaveFallback(blob, filename);
    } catch (err) {
      if (err?.name === "AbortError") return;
      console.error(err);
      openSaveFallback(blob, filename);
    }
  };

  const downloadAll = async () => {
    const blobs = await exportSlideBlobs(allSlideIndices());
    if (!blobs.length) return;
    try {
      downloadBlob(await zipBlobs(blobs, exportFormat), "carousel.zip");
    } catch (error) {
      console.error("ZIP export failed:", error);
      setExportError("打包下載失敗，請改用單張下載。");
    }
  };

  const exportProject = () => {
    try {
      const data = compactSnapshotRefs(captureSnapshot());
      // No indentation: the file is mostly photo data and pretty-printing can
      // push a large project past the engine's string length limit.
      const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
      const filename = `scrl-project-${new Date().toISOString().slice(0, 10)}.json`;
      downloadBlob(blob, filename);
      setExportError(
        blob.size > MAX_PROJECT_FILE_BYTES
          ? "作品檔超過 300MB，之後會無法開啟。請先移除一些照片再匯出一次。"
          : `已匯出 ${filename}`
      );
    } catch (err) {
      console.error("Failed to export project:", err);
      setExportError("作品檔匯出失敗，照片可能太多。請移除一些照片後再試。");
    }
  };

  const importProject = async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      if (file.size > MAX_PROJECT_FILE_BYTES) throw new ProjectValidationError("作品檔太大（上限 300MB）");
      const project = sanitizeProject(JSON.parse(await file.text()));
      const name = cleanProjectName(file.name.replace(/\.json$/i, ""));
      // A project file opens as a new project; the one that was open stays in the list.
      await runProjectTask(async () => {
        if (!(await saveOpenProject())) {
          setExportError(SAVE_FIRST_FAILED);
          return;
        }
        replaceCanvas(
          () => {
            historyLockRef.current = true;
            applySnapshot(project);
            clearHistory();
            setUserZoom(1);
            setPan({ x: 0, y: 0 });
            setPreviews([]);
            adoptProject(newProjectId(), name);
          },
          { saveAfter: true }
        );
        setExportError(`已開啟「${name}」，存成新的作品。`);
      });
    } catch (err) {
      console.error("Failed to import project:", err);
      const reason = err instanceof ProjectValidationError ? `${err.message}。` : "";
      setExportError(`無法開啟這個作品檔。${reason}請選擇由 scrl 匯出的 .json 檔。`);
    }
  };

  // Assigned on every render so the single window listener below always runs
  // the latest closure, whatever state it reads.
  keyDownHandlerRef.current = (e) => {
    if (!activeRef.current) return;
    // A dialog owns the keyboard while it is open.
    if (confirmRequest || exportDialogOpen) return;

    const target = e.target instanceof Element ? e.target : null;
    // Fields that use these keys themselves: text entry, sliders, selects, option groups.
    const inControl = !!target?.closest('input, textarea, select, [contenteditable="true"], [role="radiogroup"]');
    // Fields with their own undo; a slider or checkbox has none, so the editor's applies there.
    const inTextField = !!target?.closest(
      'textarea, [contenteditable="true"], input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="color"]):not([type="file"]):not([type="button"])'
    );
    const command = e.metaKey || e.ctrlKey;
    if (command && inTextField && ["z", "y", "d"].includes(e.key.toLowerCase())) return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
      e.preventDefault();
      undo();
    }

    if (
      ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") ||
      ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "z")
    ) {
      e.preventDefault();
      redo();
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      if (!inControl && (selectedId || selectedSlotId)) removeSelected();
    }

    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      if (!inControl && (selectedId || selectedSlotId)) {
        e.preventDefault();
        const step = e.shiftKey ? 24 : 8;
        if (e.key === "ArrowUp") nudgeSelectedBox(0, -step);
        if (e.key === "ArrowDown") nudgeSelectedBox(0, step);
        if (e.key === "ArrowLeft") nudgeSelectedBox(-step, 0);
        if (e.key === "ArrowRight") nudgeSelectedBox(step, 0);
      }
    }

    // With focus on the canvas, Enter picks the first object and Tab walks
    // through the rest in reading order; Escape releases the selection so
    // Tab leaves the canvas again.
    if (document.activeElement === containerRef.current && (e.key === "Enter" || e.key === "Tab") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const hasSelection = !!(selectedId || selectedSlotId);
      if (e.key === "Enter" ? !hasSelection : hasSelection) {
        const targets = [
          ...templateSlots.filter(isSelectable).map((slot) => ({ kind: "slot", id: slot.id, x: slot.x, y: slot.y })),
          ...elements.filter(isSelectable).map((el) => ({ kind: "element", id: el.id, x: el.x, y: el.y })),
        ].sort((a, b) =>
          Math.floor(a.x / singleW) - Math.floor(b.x / singleW) || a.y - b.y || a.x - b.x
        );
        if (targets.length) {
          e.preventDefault();
          const current = targets.findIndex((target) =>
            target.kind === "slot" ? target.id === selectedSlotId : target.id === selectedId
          );
          const next = current === -1
            ? targets[0]
            : targets[(current + (e.shiftKey ? -1 : 1) + targets.length) % targets.length];
          setSelectedSlotId(next.kind === "slot" ? next.id : null);
          setSelectedId(next.kind === "element" ? next.id : null);
        }
      }
    }

    if (e.key === "Escape" && (selectedId || selectedSlotId)) {
      if (!inControl) clearSelection();
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicateSelected();
    }
  };

  useEffect(() => {
    const onKeyDown = (e) => keyDownHandlerRef.current?.(e);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const onWheelScaleSelected = (e) => {
    if (!(e.evt.ctrlKey || e.evt.metaKey)) return;
    if (!selectedItem) return;
    e.evt.preventDefault();

    const delta = e.evt.deltaY;
    const factor = delta > 0 ? 0.96 : 1.04;
    if (["image", "sticker", "text"].includes(selectedItem.type)) pushHistory(`wheel:${selectedItem.id}`);

    if (selectedItem.type === "image" || selectedItem.type === "sticker") {
      updateElement({
        ...selectedItem,
        width: Math.max(40, selectedItem.width * factor),
        height: Math.max(40, selectedItem.height * factor),
      });
    }

    if (selectedItem.type === "text") {
      updateElement({
        ...selectedItem,
        fontSize: Math.max(12, selectedItem.fontSize * factor),
      });
    }
  };

  const renderBackground = () => {
    if (backgroundMode === "solid") {
      return <Rect x={0} y={0} width={canvasW} height={canvasH} fill={bgPrimary} listening={false} />;
    }

    return (
      <Rect
        x={0}
        y={0}
        width={canvasW}
        height={canvasH}
        fillLinearGradientStartPoint={{ x: 0, y: 0 }}
        fillLinearGradientEndPoint={{ x: canvasW, y: canvasH }}
        fillLinearGradientColorStops={createGradientStops(bgPrimary, bgSecondary)}
        listening={false}
      />
    );
  };

  const drawable = elements.filter((el) => el.type !== "frameRect");

  const getDistance = (touches) => {
    const [a, b] = touches;
    const dx = a.clientX - b.clientX;
    const dy = a.clientY - b.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  };

  const getMidpoint = (touches) => {
    const [a, b] = touches;
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  };

  const getAngle = (touches) => {
    const [a, b] = touches;
    return Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * (180 / Math.PI);
  };

  const startViewportPan = (clientX, clientY) => {
    gestureRef.current.isPanning = true;
    gestureRef.current.startX = clientX;
    gestureRef.current.startY = clientY;
    gestureRef.current.startPanX = panRef.current.x;
    gestureRef.current.startPanY = panRef.current.y;
  };

  const handleViewportPointerDown = (e) => {
    const target = e.target;
    const isStageWrap = target.classList?.contains("canvas-stage-wrap");
    const isPanBg = target.classList?.contains("stage-pan-layer");
    const isScaleBox = target.classList?.contains("stage-scale-box");

    if (!(isStageWrap || isPanBg || isScaleBox)) return;

    startViewportPan(e.clientX, e.clientY);
  };

  const handleViewportPointerMove = (e) => {
    if (!gestureRef.current.isPanning) return;
    const dx = e.clientX - gestureRef.current.startX;
    const dy = e.clientY - gestureRef.current.startY;
    const next = clampPan(
      gestureRef.current.startPanX + dx,
      gestureRef.current.startPanY + dy,
      userZoom
    );
    applyPanPreview(next);
  };

  const handleViewportPointerUp = () => {
    if (gestureRef.current.isPanning) commitPanPreview();
    gestureRef.current.isPanning = false;
  };

  const handleViewportTouchStart = (e) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      setViewportInteracting(true);
      const distance = getDistance(e.touches);
      const midpoint = getMidpoint(e.touches);
      const angle = getAngle(e.touches);

      gestureRef.current.pinchStartDistance = Math.max(1, distance);
      gestureRef.current.pinchStartAngle = angle;
      gestureRef.current.pinchStartZoom = userZoom;
      gestureRef.current.pinchStartPan = { ...panRef.current };
      gestureRef.current.pinchCenter = midpoint;
      gestureRef.current.isPanning = false;
      gestureRef.current.pinchLocked = true;
      gestureRef.current.lastPinchAt = Date.now();
      setViewportInteracting(true);

      const hasSelectedTarget =
        !!selectedSlot ||
        !!(selectedItem && (selectedItem.type === "image" || selectedItem.type === "sticker"));

      // Selected photos follow the two-finger midpoint in canvas coordinates.
      if (hasSelectedTarget) {
        e.stopPropagation();
        pushHistory();
        setCanvasInteracting(true);
        gestureRef.current.pinchMode = "object";

        const start = selectedSlot || selectedItem;
        const rect = stageRef.current.container().getBoundingClientRect();
        gestureRef.current.pinchScale = displayScale;
        gestureRef.current.pinchPoint = {x: (midpoint.x - rect.left) / displayScale,
          y: (midpoint.y - rect.top) / displayScale};
        gestureRef.current.pinchTargetType = selectedSlot ? "slot" : "item";
        gestureRef.current.pinchTargetId = start.id;
        gestureRef.current.pinchStartObject = {...start};
        gestureRef.current.pinchLastObject = {...start};
        const node = selectableNodesRef.current.get(`${selectedSlot ? "slot" : "element"}:${start.id}`);
        node?.stopDrag();
        return;

      }

      // 只有完全沒選物件時，才允許 viewport pinch
      gestureRef.current.pinchTargetType = null;
      gestureRef.current.pinchTargetId = null;
      gestureRef.current.pinchMode = "viewport";
      gestureRef.current.pinchStartObject = null;
      return;
    }

    if (e.touches.length === 1) {
      const target = e.target;
      const isStageWrap = target.classList?.contains("canvas-stage-wrap");
      const isPanBg = target.classList?.contains("stage-pan-layer");
      const isScaleBox = target.classList?.contains("stage-scale-box");

      if (!(isStageWrap || isPanBg || isScaleBox)) {
        gestureRef.current.isPanning = false;
        return;
      }

      startViewportPan(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleViewportTouchMove = (e) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      const distance = getDistance(e.touches);
      const midpoint = getMidpoint(e.touches);
      const ratio = distance / gestureRef.current.pinchStartDistance;
      const currentAngle = getAngle(e.touches);
      const angleDelta = getShortestAngleDelta(currentAngle, gestureRef.current.pinchStartAngle);
      gestureRef.current.pinchLastRatio = ratio;
      gestureRef.current.pinchLastAngleDelta = angleDelta;

      const hasSelectedTarget =
        !!selectedSlot ||
        !!(selectedItem && (selectedItem.type === "image" || selectedItem.type === "sticker"));

      if (hasSelectedTarget) {
        e.preventDefault();
        e.stopPropagation();

        if (gestureRef.current.pinchMode === "object") {
          // At most one update per frame, however often the touch fires.
          const frame = pinchFrameRef.current;
          frame.args = [ratio, angleDelta, midpoint];
          if (frame.raf == null) {
            frame.raf = requestAnimationFrame(() => {
              frame.raf = null;
              const args = frame.args;
              frame.args = null;
              if (args) applySelectionPinchLatest(...args);
            });
          }
          return;
        }

        return;
      }

      const nextZoom = clamp(gestureRef.current.pinchStartZoom * ratio, MIN_ZOOM, MAX_ZOOM);

      const oldScale = fitScale * gestureRef.current.pinchStartZoom;
      const newScale = fitScale * nextZoom;

      const contentX =
        (gestureRef.current.pinchCenter.x - gestureRef.current.pinchStartPan.x) / oldScale;
      const contentY =
        (gestureRef.current.pinchCenter.y - gestureRef.current.pinchStartPan.y) / oldScale;

      let nextPanX = midpoint.x - contentX * newScale;
      let nextPanY = midpoint.y - contentY * newScale;

      applyZoomPreview(nextZoom, clampPan(nextPanX, nextPanY, nextZoom));
      return;
    }

    if (e.touches.length === 1 && gestureRef.current.isPanning) {
      e.preventDefault();
      const dx = e.touches[0].clientX - gestureRef.current.startX;
      const dy = e.touches[0].clientY - gestureRef.current.startY;
      const next = clampPan(
        gestureRef.current.startPanX + dx,
        gestureRef.current.startPanY + dy,
        userZoom
      );
      applyPanPreview(next);
    }
  };

  const handleViewportTouchEnd = () => {
    const gesture = gestureRef.current;
    if (gesture.pinchLocked) gesture.lastPinchAt = Date.now();
    const frame = pinchFrameRef.current;
    if (frame.raf != null) cancelAnimationFrame(frame.raf);
    frame.raf = null;
    if (frame.args && gesture.pinchMode === "object") applySelectionPinch(...frame.args);
    frame.args = null;
    commitZoomPreview();
    setCanvasInteracting(false);
    if (gesture.pinchMode === "object" && gesture.pinchLastObject) {
      const next = finishPinch(gesture.pinchLastObject, gesture.pinchTargetType === "slot");
      if (gesture.pinchTargetType === "slot") updateSlot(next);
      else updateElement(next);
    }
    gesture.pinchLastObject = null;
    if (gestureRef.current.isPanning) commitPanPreview();
    gestureRef.current.isPanning = false;
    gestureRef.current.pinchMode = "viewport";
    gestureRef.current.pinchStartObject = null;
    gestureRef.current.pinchLastRatio = 1;
    gestureRef.current.pinchLastAngleDelta = 0;
    gestureRef.current.pinchTargetType = null;
    gestureRef.current.pinchTargetId = null;
    gestureRef.current.pinchLocked = false;
    setViewportInteracting(false);
  };

  const updateElementStable = useLatestCallback(updateElement);
  const updateSlotStable = useLatestCallback(updateSlot);
  const pushHistoryStable = useLatestCallback(pushHistory);

  const transformerAnchorSize = useMemo(() => {
    if (typeof window !== "undefined" && (window.innerWidth < 768 || window.matchMedia?.("(pointer: coarse)").matches)) return 46;
    return 24;
  }, []);

  const projectPanelProject = {
    count: slides,
    ratio: ratioKey,
    backgroundMode,
    backgroundColor: bgPrimary,
    backgroundColor2: bgSecondary,
    maxCount: maxSlidesFor(ratioKey),
  };

  const setProjectPanelProject = (updater) => {
    const prev = {
      count: slides,
      ratio: ratioKey,
      backgroundMode,
      backgroundColor: bgPrimary,
      backgroundColor2: bgSecondary,
    };

    const next = typeof updater === "function" ? updater(prev) : updater;
    // A taller ratio fits fewer slides on devices with a canvas size limit.
    const slideLimit = maxSlidesFor(next.ratio ?? prev.ratio);
    if ((next.count ?? prev.count) > slideLimit) {
      next.count = slideLimit;
      setExportError(`這個裝置在 ${next.ratio ?? prev.ratio} 最多 ${slideLimit} 張，已調整張數。`);
    }

    const merged = { ...prev, ...next };
    const fields = changedKeys(prev, merged);
    if (!fields) return;
    const layoutChanged = merged.ratio !== prev.ratio || merged.count !== prev.count;

    const commit = () => {
      // Dragging a colour picker fires continuously; steppers and ratio are single steps.
      const isColorDrag = fields === "backgroundColor" || fields === "backgroundColor2";
      pushHistory(isColorDrag ? `canvas:${fields}` : null);
      setSlides(merged.count);
      setRatioKey(merged.ratio);
      setBackgroundMode(merged.backgroundMode);
      setBgPrimary(merged.backgroundColor);
      setBgSecondary(merged.backgroundColor2);
      // Coordinates are absolute, so the layout is rebuilt for the new canvas.
      if (layoutChanged) applyLayout(templateId, merged.ratio, merged.count, { sameTemplate: true });
    };

    const removed = itemsBeyond(
      [...elements.filter((el) => !el.isTemplateManaged), ...templateSlots.filter(isCustomSlot)],
      RATIOS[merged.ratio].w * merged.count
    );
    if (!removed.length) {
      commit();
      return;
    }
    setConfirmRequest({
      title: `刪除後面的 ${removed.length} 個物件？`,
      body: `減少到 ${merged.count} 張後，放在後面幾張的 ${removed.length} 個物件會一起刪除。之後可以用復原救回。`,
      confirmLabel: "減少張數",
      onConfirm: commit,
    });
  };

  const templateDescriptions = {
    blank: "從空白輪播開始",
    magazine: "封面照與標題留白",
    cover: "大型主視覺開場",
    film: "每張一格照片日記",
    split: "左邊文字、右邊照片",
    frame: "單張大照片，四周留白",
    grid4: "四宮格拼貼",
    duo: "前後對照或比較",
    triptych: "三段式故事",
    polaroid: "生活感照片拼貼",
    quote: "語錄與人物照",
    product: "商品照片與賣點",
    checker: "多張照片作品集",
    "swap-square": "上下兩張照片互換中央方形",
  };

  const projectPanelTemplates = useMemo(() => TEMPLATES.map((t) => ({
    id: t.id,
    name: t.name,
    description: templateDescriptions[t.id] || "",
    preview: buildTemplateLayout(t.id, singleW, canvasH, slides),
    previewWidth: canvasW,
    previewHeight: canvasH,
  })), [singleW, canvasH, slides]);

  const projectPanelStickers = STICKERS.map((st) => ({
    id: st.id,
    name: st.label,
    src:
      "data:image/svg+xml;utf8," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
          <rect width="200" height="200" rx="28" fill="#111827"/>
          <text x="100" y="108" text-anchor="middle" font-size="28" fill="white" font-family="Arial">${st.label}</text>
        </svg>`
      ),
    stickerType: st.type,
  }));

  const handleUploadImages = () => fileRef.current?.click();
  const handleAddText = () => addText();
  const handleAddFrame = () => addFrame();
  const handleExportJson = () => exportProject();
  // Opens as a new project, so nothing on the canvas is replaced or lost.
  const handleImportJson = () => importRef.current?.click();
  const handleTemplateSelect = (id) => {
    applyTemplate(id);
    setExportError(TEMPLATE_APPLIED_MESSAGE);
    if (isMobile) {
      setMobileDrawerOpen(false);
      showSlides(null);
    }
  };

  const selectedLayerIndex = layerRows.findIndex((row) => `${row.kind}:${row.id}` === selectedLayerKey);
  const mobileSelectedActions = {
    hasSelection: !!selectedItem || !!selectedSlot,
    canReorder: !!selectedItem || !!selectedSlot,
    isCropSlot: !!selectedSlot?.imageSrc,
    fitLabel: selectedSlot?.imageSrc ? "單張4:5" : "做成4:5",
    spanLabel: selectedSlot ? "跨兩張輪播" : "跨兩張",
    rotateLabel: selectedSlot?.imageSrc ? "旋轉照片" : "旋轉90",
    onScaleDown: () => scaleSelectedBox(0.92),
    onScaleUp: () => scaleSelectedBox(1.08),
    onNudgeUp: () => nudgeSelectedBox(0, -8),
    onNudgeDown: () => nudgeSelectedBox(0, 8),
    onNudgeLeft: () => nudgeSelectedBox(-8, 0),
    onNudgeRight: () => nudgeSelectedBox(8, 0),
    onCropZoomOut: () => zoomSelectedSlot(-1),
    onCropZoomIn: () => zoomSelectedSlot(1),
    onCropUp: () => nudgeSelectedSlot(0, -1),
    onCropDown: () => nudgeSelectedSlot(0, 1),
    onCropLeft: () => nudgeSelectedSlot(-1, 0),
    onCropRight: () => nudgeSelectedSlot(1, 0),
    onFit45: setSelectedCrop45,
    onSpanTwoSlides: spanSelectedBoxAcrossTwoSlides,
    onRotate90: rotateSelectedBox90,
    onAlign: selectedSlot?.swapLayer === "base" ? null : alignSelectedBox,
    onMoveLayer: moveSelectedLayer,
    layerAtTop: selectedLayerIndex === 0,
    layerAtBottom: selectedLayerIndex === layerRows.length - 1,
    onBringForward: selectedSlot ? bringForwardSlot : bringForward,
    onSendBackward: selectedSlot ? sendBackwardSlot : sendBackward,
    onDuplicate: duplicateSelected,
    onRemove: removeSelected,
  };
  const handleAddAssetToCanvas = (asset) => addImageToCanvas(asset);
  const handleAddStickerToCanvas = (sticker) => addSticker(sticker.stickerType || sticker.type);
  const handleAddPackStickerToCanvas = (pack, sticker) => addSticker("pack", { packId: pack.id, sticker });

  const repairSwapAlignment = () => {
    pushHistory();
    const layout = buildTemplateLayout("swap-square", singleW, canvasH, slides).slots;
    setTemplateSlots(previous => previous.map(slot => {
      const target = layout.find(candidate => candidate.swapGroup === slot.swapGroup && candidate.swapSource === slot.swapSource && candidate.swapLayer === slot.swapLayer);
      if (!target) return slot;
      return {...slot, x: target.x, y: target.y, width: target.width, height: target.height,
        rotation: 0, radius: 0, strokeWidth: 0, imageFitWidth: undefined, imageFitHeight: undefined};
    }));
    setPreviews([]);
    setPreviewsStale(true);
    setMobileDrawerOpen(false);
    clearSelection();
  };

  const selectionLabel = (selectedItem || selectedSlot) ? getSelectedTypeLabel(selectedItem, selectedSlot) : null;
  // 修這張 is offered for a photo: a frame holding one, or a free photo.
  const canRetouchSelection = !!selectedSlot?.imageSrc || selectedItem?.type === "image";
  useEffect(() => {
    if ((mobileTab === "edit" || mobileTab === "arrange") && !selectionLabel) setMobileDrawerOpen(false);
  }, [mobileTab, selectionLabel]);
  // Tapping an empty frame selects it and opens the photos, as its label says.
  const pickPhotoForSlot = useLatestCallback(() => {
    // Lifting the fingers after a pinch can read as a tap.
    if (Date.now() - (gestureRef.current.lastPinchAt || 0) < 400) return;
    openPhotoPicker();
  });
  const openPhotoPicker = () => {
    if (isMobile) {
      setMobileTab("assets");
      setMobileDrawerOpen(true);
    } else {
      openSideTab("assets");
    }
  };
  const showRepairSwap = templateId === "swap-square";

  const panelTabs = [
    { key: "layout", label: "版面", icon: LayoutTemplate },
    { key: "assets", label: "照片", icon: ImagePlus },
    { key: "elements", label: "元素", icon: Shapes },
    { key: "layers", label: "圖層", icon: Layers },
  ];

  const renderPanel = (key) => {
    switch (key) {
      case "layout":
        return (
          <LayoutPanel
            templates={projectPanelTemplates}
            activeTemplateId={templateId}
            onSelectTemplate={handleTemplateSelect}
            project={projectPanelProject}
            setProject={setProjectPanelProject}
            showGuides={showGuides}
            onToggleGuides={() => setShowGuides((value) => !value)}
          />
        );
      case "assets":
        return <AssetPanel assets={images} selectedSlot={selectedSlot} onUpload={handleUploadImages} onPick={handleAddAssetToCanvas} onRemove={removeAsset} />;
      case "elements":
        return <ElementsPanel stickers={projectPanelStickers} onAddText={handleAddText} onAddFrame={handleAddFrame} onAddSticker={handleAddStickerToCanvas} onAddPackSticker={handleAddPackStickerToCanvas} />;
      case "layers":
        return (
          <LayersPanel
            rows={layerRows}
            selectedKey={selectedLayerKey}
            currentPage={visibleSlideIndex + 1}
            onSelect={selectLayer}
            onToggleHidden={(row) => toggleLayerFlag(row, "hidden")}
            onToggleLocked={(row) => toggleLayerFlag(row, "locked")}
            onMoveSelected={moveSelectedLayer}
            onReorder={dropLayerOnto}
          />
        );
      case "file":
        return (
          <FilePanel
            draftStatus={draftStatusText(draftState)}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
            onClearDraft={clearSavedDraft}
            projects={projects}
            currentProjectId={projectId}
            projectName={projectName}
            isBusy={isProjectBusy}
            storageInfo={storageInfo}
            onRenameProject={renameOpenProject}
            onOpenProject={(id) => {
              setWorksOpen(false);
              openProject(id);
            }}
            onNewProject={() => {
              setWorksOpen(false);
              createProject();
            }}
            onDuplicateProject={copyProject}
            onDeleteProject={confirmRemoveProject}
            onRepairSwap={showRepairSwap ? repairSwapAlignment : null}
          />
        );
      case "edit":
        return (
          <InspectorContent
            selectedItem={selectedItem}
            selectedSlot={selectedSlot}
            updateElement={editElement}
            updateSlot={editSlot}
            fontStatus={fontStatus}
            onRetryFonts={retryFonts}
          />
        );
      case "arrange":
        return <ArrangeControls actions={mobileSelectedActions} />;
      case "export":
        return <ExportPanel {...exportPanelProps} />;
      default:
        return null;
    }
  };

  const exportPanelProps = {
    previews: previews.map((src, idx) => ({
      id: `preview-${idx + 1}`,
      src,
      width: exportW,
      height: exportH,
    })),
    onDownloadOne: async (preview, index) => {
      const blob = await exportSlideBlob(index);
      if (blob) downloadBlob(blob, sliceFilename(index, exportFormat));
    },
    onSaveOne: isMobile
      ? async (preview, index) => {
          const blob = await exportSlideBlob(index);
          if (blob) shareBlobToIOS(blob, sliceFilename(index, exportFormat));
        }
      : null,
    onDownloadAll: downloadAll,
    isBusy: isExporting,
    isStale: previewsStale,
    hasFailed: exportFailed,
    failMessage: exportFailMessage,
    onRefresh: refreshPreviews,
    exportScale,
    onExportScaleChange: setExportScale,
    qualityOptions: [
      { value: 1, label: `標準 ${singleW}×${singleH}` },
      { value: 2, label: `高畫質 ${singleW * 2}×${singleH * 2}` },
    ],
    exportFormat,
    onExportFormatChange: setExportFormat,
  };

  function openWorks() {
    if (isMobile) {
      setMobileTab("file");
      setMobileDrawerOpen(true);
    } else {
      setWorksOpen((open) => !open);
    }
  }

  // Opening, starting or importing a work puts the panel away.
  useEffect(() => {
    setWorksOpen(false);
  }, [projectId]);

  // Leaving for 修圖 puts the panel away (its keys must not catch that tab's
  // Escape); the works button there asks for it on the way back.
  useEffect(() => {
    if (!active) {
      setWorksOpen(false);
      return;
    }
    if (takeWorksRequest()) openWorks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const sheetTitles = { layout: "版面", assets: "照片", elements: "元素", layers: "圖層", file: "我的作品", edit: "調整", arrange: "排列", export: "輸出" };
  // 調整 and 排列 act on the selection: the sheet stays low so it shows.
  const isSelectionSheet = mobileTab === "edit" || mobileTab === "arrange";
  const zoomPercent = Math.round(displayScale * 100);

  return (
    <div className={`app ${isMobile ? "app--mobile" : "app--desktop"}`} {...fileDropHandlers}>
      <p className="rotate-hint" role="status">橫放時畫布太小，請把手機轉回直向再編輯。</p>
      <TopBar
        ref={worksButtonRef}
        mode="slicer"
        draftState={draftState}
        onOpenWorks={openWorks}
        worksOpen={isMobile ? mobileDrawerOpen && mobileTab === "file" : worksOpen}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        onUndo={undo}
        onRedo={redo}
        onExport={handleOutput}
        isExporting={isExporting}
        canExport={hasStartedProject}
        quiet={isMobile && mobileDrawerOpen && mobileTab === "export"}
      />

      {!isMobile && (
        <WorksPopover open={worksOpen} onClose={closeWorks} anchorRef={worksButtonRef}>
          {renderPanel("file")}
        </WorksPopover>
      )}

      <div className="workspace" inert={isMobile && mobileDrawerOpen ? "" : undefined}>
        {!isMobile && (
          <SidePanel
            tabs={panelTabs}
            activeTab={sideTab}
            collapsed={sidePanelCollapsed}
            onTabChange={(key) => {
              if (key === sideTab && !sidePanelCollapsed) setSidePanelCollapsed(true);
              else openSideTab(key);
            }}
          >
            {renderPanel(sideTab)}
          </SidePanel>
        )}

        <main className="canvas-area">
          <div
            ref={containerRef}
            className="canvas-viewport"
            tabIndex={0}
            role="group"
            aria-label="畫布。按 Enter 選取第一個物件，Tab 切換下一個，方向鍵移動，Esc 取消選取"
            onPointerDown={handleViewportPointerDown}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={handleViewportPointerUp}
            onPointerCancel={handleViewportPointerUp}
            onTouchStartCapture={handleViewportTouchStart}
            onTouchMoveCapture={handleViewportTouchMove}
            onTouchEndCapture={handleViewportTouchEnd}
            onTouchCancelCapture={handleViewportTouchEnd}
            onDoubleClick={resetView}
          >
            {isFileDragOver && (
              <div className="drop-hint" aria-hidden="true">
                <ImagePlus size={28} strokeWidth={1.5} />
                放開以加入照片
              </div>
            )}

            {isExporting && (
              <div className="canvas-chip canvas-chip--top" role="status">
                正在輸出…（{exportW}×{exportH}）
              </div>
            )}

            {!isMobile && selectionLabel && !isExporting && (
              <div className="canvas-chip canvas-chip--top" role="status">
                {selectionLabel}，旋轉 {rotationDisplay}°
              </div>
            )}

            {!hasStartedProject && (
              <section className="start-card" onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
                <span className="start-card__mark" aria-hidden="true">
                  <GalleryHorizontal size={28} strokeWidth={1.6} />
                </span>
                <h2>做一組 IG 輪播</h2>
                <p>照片只留在你的裝置，不會上傳。</p>
                <ol className="start-card__steps">
                  <li><span>1</span>放照片</li>
                  <li><span>2</span>排版</li>
                  <li><span>3</span>輸出</li>
                </ol>
                <div className="start-card__actions">
                  <button type="button" className="btn btn--primary" onClick={handleUploadImages}>
                    <ImagePlus strokeWidth={1.8} size={18} aria-hidden="true" />
                    上傳照片
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      if (isMobile) {
                        setMobileTab("layout");
                        setMobileDrawerOpen(true);
                      } else {
                        openSideTab("layout");
                      }
                    }}
                  >
                    <LayoutTemplate strokeWidth={1.8} size={18} aria-hidden="true" />
                    選模板
                  </button>
                </div>
              </section>
            )}

            {isMobile && slides > mobileVisibleSlideCount && (
              <div className="canvas-scrollbar" aria-hidden="true">
                <div
                  ref={mobileScrollbarThumbRef}
                  className="canvas-scrollbar__thumb"
                  style={{
                    width: `${Math.max(28, (mobileVisibleSlideCount / slides) * 100)}%`,
                    left: `${(100 - Math.max(28, (mobileVisibleSlideCount / slides) * 100)) * mobileScrollProgress}%`,
                  }}
                />
              </div>
            )}

          <div
            ref={panLayerRef}
            className="stage-pan-layer"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
          >
            <div
              ref={scaleBoxRef}
              className="stage-scale-box"
              style={{ width: canvasW * displayScale, height: canvasH * displayScale, borderRadius: 40 * displayScale }}
            >
              <div
                ref={realSizeRef}
                className="stage-real-size"
                style={{
                  width: canvasW,
                  height: canvasH,
                  transform: `scale(${displayScale})`,
                  transformOrigin: "top left",
                }}
              >
                <Stage
                  ref={stageRef}
                  width={canvasW}
                  height={canvasH}
	                    onMouseDown={(e) => {
	                      if (isInteractingRef.current) return;
	                      const clickedOnEmpty = e.target === e.target.getStage();
	                      if (clickedOnEmpty) {
	                        clearSelection();
	                        if (isMobile) startViewportPan(e.evt.clientX, e.evt.clientY);
	                      }
	                    }}
	                    onTouchStart={(e) => {
	                      if (isInteractingRef.current) return;
	                      const touchCount = e.evt?.touches?.length || 0;
	                      if (touchCount > 1) return;
	                      const clickedOnEmpty = e.target === e.target.getStage();
	                      if (clickedOnEmpty) {
	                        clearSelection();
	                        const touch = e.evt.touches?.[0];
	                        if (isMobile && touch) startViewportPan(touch.clientX, touch.clientY);
	                      }
	                    }}
                  onWheel={onWheelScaleSelected}
                >
                  <Layer>
                    {renderBackground()}

                    {visibleLayerOrder.map((entry) => {
                      if (entry.kind === "slot") {
                        const slot = templateSlots.find((candidate) => candidate.id === entry.id);
                        if (!slot || slot.hidden) return null;
                        return (
                          <TemplateSlot
                            key={`slot-${slot.id}`}
                            slot={slot}
                            sourceSlot={slot.swapLayer === "overlay" ? templateSlots.find(candidate =>
                              candidate.swapLayer === "base" && candidate.swapGroup === slot.swapGroup && candidate.swapSource === slot.swapSource
                            ) : null}
                            isSelected={!isExporting && slot.id === selectedSlotId}
                            onSelect={selectSlotById}
                            onPickPhoto={pickPhotoForSlot}
                            onChange={updateSlotStable}
                            snapGuides={snapGuides}
                            canvasW={canvasW}
                            canvasH={canvasH}
                            transformerAnchorSize={transformerAnchorSize}
                            editing={!isExporting}
	                              onInteractionChange={setObjectInteracting}
                            pushHistory={pushHistoryStable}
                            registerSelectableNode={registerSelectableNode}
                            onSnapChange={updateLiveGuides}
                          />
                        );
                      }

                      const item = elements.find((candidate) => candidate.id === entry.id);
                      if (!item || item.hidden || item.type === "frameRect") return null;

                      if (item.type === "image") {
                        return (
                          <DraggableImage
                            key={item.id}
                            item={item}
	                              isSelected={!isExporting && item.id === selectedId}
                            onSelect={selectElementById}
                            onChange={updateElementStable}
                            snapGuides={snapGuides}
                            canvasW={canvasW}
                            canvasH={canvasH}
                            transformerAnchorSize={transformerAnchorSize}
                            editing={!isExporting}
                            keepRatioOnTransform={modifiers.shift || isMobile}
                            centeredScaling={modifiers.alt}
	                              onInteractionChange={setObjectInteracting}
                            pushHistory={pushHistoryStable}
                            registerSelectableNode={registerSelectableNode}
                            onSnapChange={updateLiveGuides}
                          />
                        );
                      }

                      if (item.type === "text") {
                        return (
                          <DraggableText
                            key={item.id}
                            item={item}
                            fontEpoch={fontEpoch}
	                              isSelected={!isExporting && item.id === selectedId}
                            onSelect={selectElementById}
                            onChange={updateElementStable}
                            snapGuides={snapGuides}
                            canvasW={canvasW}
                            canvasH={canvasH}
                            transformerAnchorSize={transformerAnchorSize}
                            editing={!isExporting}
	                              onInteractionChange={setObjectInteracting}
                            pushHistory={pushHistoryStable}
                            registerSelectableNode={registerSelectableNode}
                            onSnapChange={updateLiveGuides}
                          />
                        );
                      }

                      if (item.type === "sticker") {
                        return (
                          <StickerShape
                            key={item.id}
                            item={item}
	                              isSelected={!isExporting && item.id === selectedId}
                            onSelect={selectElementById}
                            onChange={updateElementStable}
                            snapGuides={snapGuides}
                            canvasW={canvasW}
                            canvasH={canvasH}
                            transformerAnchorSize={transformerAnchorSize}
                            editing={!isExporting}
                            centeredScaling={modifiers.alt}
	                              onInteractionChange={setObjectInteracting}
                            pushHistory={pushHistoryStable}
                            registerSelectableNode={registerSelectableNode}
                            onSnapChange={updateLiveGuides}
                          />
                        );
                      }

                      return null;
                    })}

                    {!isExporting &&
                      Array.from({ length: slides - 1 }).map((_, i) => (
                        <Line
                          key={`slice-${i}`}
                          name="editor-overlay"
                          points={[(i + 1) * singleW, 0, (i + 1) * singleW, canvasH]}
                          stroke="#f8fafc"
                          shadowColor="#172033"
                          shadowBlur={2 / displayScale}
                          dash={[7 / displayScale, 5 / displayScale]}
                          strokeWidth={1.5 / displayScale}
                          listening={false}
                        />
                      ))}

                    {!isExporting && showGuides && (
                      <>
                        {activeGuides.vertical.map((x, idx) => (
                          <React.Fragment key={`gv-${idx}`}>
                            <Line
                              points={[x, 0, x, canvasH]}
                              stroke={hexToRgba("#35f2a1", 0.22)}
                              strokeWidth={isMobile ? 6 : 10}
                            />
                            <Line
                              points={[x, 0, x, canvasH]}
                              stroke={hexToRgba("#35f2a1", 0.98)}
                              dash={[14, 8]}
                              strokeWidth={isMobile ? 2 : 3}
                            />
                          </React.Fragment>
                        ))}
                        {activeGuides.horizontal.map((y, idx) => (
                          <React.Fragment key={`gh-${idx}`}>
                            <Line
                              points={[0, y, canvasW, y]}
                              stroke={hexToRgba("#35f2a1", 0.22)}
                              strokeWidth={isMobile ? 6 : 10}
                            />
                            <Line
                              points={[0, y, canvasW, y]}
                              stroke={hexToRgba("#35f2a1", 0.98)}
                              dash={[14, 8]}
                              strokeWidth={isMobile ? 2 : 3}
                            />
                          </React.Fragment>
                        ))}
                      </>
                    )}

                    <SelectionTransformer
                      selectedNode={selectedNode}
                      selectedType={selectedNodeType}
                      editing={!isExporting}
                      transformerAnchorSize={transformerAnchorSize}
                      keepRatioOnTransform={modifiers.shift || isMobile}
                      centeredScaling={modifiers.alt}
                    />
                  </Layer>
                </Stage>
              </div>
            </div>
          </div>
            <div className="canvas-controls" onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
              <div className="pill" role="group" aria-label="切換輪播頁">
                <IconButton icon={ChevronLeft} label="上一張" size={16} tooltipSide="top" disabled={visibleSlideIndex === 0} onClick={() => showSlides(visibleSlideIndex - 1)} />
                <span className="pill__label" aria-live="polite">
                  {canvasW * displayScale <= containerSize.w
                    ? `共 ${slides} 張`
                    : firstVisibleSlide === lastVisibleSlide
                      ? `${firstVisibleSlide + 1} / ${slides}`
                      : `${firstVisibleSlide + 1}–${lastVisibleSlide + 1} / ${slides}`}
                </span>
                <IconButton icon={ChevronRight} label="下一張" size={16} tooltipSide="top" disabled={visibleSlideIndex === slides - 1} onClick={() => showSlides(visibleSlideIndex + 1)} />
                <span className="pill__divider" aria-hidden="true" />
                <IconButton icon={RectangleVertical} label="只看這一張" size={16} tooltipSide="top" onClick={() => showSlides(visibleSlideIndex)} />
                <IconButton icon={GalleryHorizontal} label="看全部" size={16} tooltipSide="top" onClick={() => showSlides(null)} />
              </div>
              {!isMobile && (
                <div className="pill" role="group" aria-label="縮放">
                  <IconButton icon={Minus} label="縮小畫面" size={16} tooltipSide="top" onClick={zoomOut} />
                  <button type="button" className="pill__label pill__label--button" aria-label={`符合畫面（目前 ${zoomPercent}%）`} onClick={fitToScreen}>
                    {zoomPercent}%
                    <span className="tooltip tooltip--top" aria-hidden="true">符合畫面</span>
                  </button>
                  <IconButton icon={Plus} label="放大畫面" size={16} tooltipSide="top" onClick={zoomIn} />
                </div>
              )}
            </div>
          </div>

          {isMobile && (
            <MobileToolbar
              tools={panelTabs}
              activeTool={mobileDrawerOpen ? mobileTab : null}
              onOpenTool={(key) => {
                setMobileTab(key);
                setMobileDrawerOpen(true);
              }}
              selectionLabel={selectionLabel}
              isText={selectedItem?.type === "text"}
              isSlot={!!selectedSlot}
              hasSlotPhoto={!!selectedSlot?.imageSrc}
              actions={mobileSelectedActions}
              onPickPhoto={openPhotoPicker}
              onRetouch={canRetouchSelection ? editSelectedPhoto : null}
              onOpenEdit={() => {
                setMobileTab("edit");
                setMobileDrawerOpen(true);
              }}
              onOpenArrange={() => {
                setMobileTab("arrange");
                setMobileDrawerOpen(true);
              }}
              openSheet={mobileDrawerOpen ? mobileTab : null}
              onClearSelection={clearSelection}
            />
          )}
        </main>

        {!isMobile && (
          <Inspector
            selectedItem={selectedItem}
            selectedSlot={selectedSlot}
            selectionLabel={selectionLabel}
            rotation={rotationDisplay}
            actions={mobileSelectedActions}
            updateElement={editElement}
            updateSlot={editSlot}
            onPickPhoto={openPhotoPicker}
            onRetouch={canRetouchSelection ? editSelectedPhoto : null}
            onClearSelection={clearSelection}
            fontStatus={fontStatus}
            onRetryFonts={retryFonts}
          />
        )}
      </div>

      {isMobile && (
        <MobileSheet
          open={mobileDrawerOpen}
          title={isSelectionSheet && selectionLabel ? `${sheetTitles[mobileTab]}${selectionLabel}` : sheetTitles[mobileTab]}
          onClose={() => setMobileDrawerOpen(false)}
          peek={isSelectionSheet}
          closeLabel={isSelectionSheet ? "完成" : "關閉"}
        >
          {renderPanel(mobileTab)}
        </MobileSheet>
      )}

      {!isMobile && (
        <Dialog
          open={exportDialogOpen}
          title="輸出"
          subtitle={`共 ${slides} 張，每張 ${exportW}×${exportH}`}
          onClose={() => setExportDialogOpen(false)}
          className="dialog--export"
        >
          <ExportPanel {...exportPanelProps} />
        </Dialog>
      )}

      {draftLoadFailed && (
        <div className="notice" role="alert">
          <p className="notice__text">
            讀不到上次的作品。為了不蓋掉它，現在的修改不會自動儲存。
            {waitingPhotos > 0 && `從修圖放進來的 ${waitingPhotos} 張照片先留著，作品開啟後會放進去；重新整理頁面就會不見。`}
          </p>
          <div className="notice__actions">
            <button type="button" className="btn btn--small" onClick={restoreDraft}>
              重試
            </button>
            <button type="button" className="btn btn--small" onClick={discardUnreadableDraft}>
              開新作品
            </button>
          </div>
        </div>
      )}

      {exportError && (
        <div
          className={`toast toast--fit ${isMobile && mobileDrawerOpen ? "toast--over-sheet" : isMobile && selectionLabel ? "toast--over-selection" : ""}`}
          role="status"
          aria-live="polite"
        >
          <span>{exportError}</span>
          {(exportError === TEMPLATE_APPLIED_MESSAGE || exportError === undoableMessage) && history.past.length > 0 && (
            <button
              type="button"
              className="btn btn--small"
              onClick={() => {
                undo();
                setExportError("");
              }}
            >
              復原
            </button>
          )}
        </div>
      )}

      {isMobile && saveFallback && (
        <div className="save-sheet" role="dialog" aria-modal="true" aria-label="存到相簿">
          <header className="save-sheet__head">
            <div>
              <h2>存到相簿</h2>
              <p>長按切圖即可存到相簿。</p>
            </div>
            <IconButton icon={X} label="關閉" tooltipAlign="end" onClick={closeSaveFallback} />
          </header>
          <div className="save-sheet__image">
            <img src={saveFallback.src} alt="可儲存的切圖" />
          </div>
          <div className="save-sheet__actions">
            <a className="btn" href={saveFallback.src} target="_blank" rel="noreferrer">
              開啟切圖
            </a>
            <button type="button" className="btn btn--primary" onClick={() => downloadBlob(saveFallback.blob, saveFallback.filename)}>
              下載
            </button>
          </div>
        </div>
      )}

      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={onUploadFiles} />
      <ConfirmDialog request={confirmRequest} onCancel={() => setConfirmRequest(null)} />

      <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={importProject} />
    </div>
  );
}
