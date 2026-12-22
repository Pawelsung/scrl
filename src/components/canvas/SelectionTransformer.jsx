import React, { useEffect, useMemo, useRef } from "react";
import { Transformer } from "react-konva";
import { ROTATION_SNAPS } from "../../lib/pinchTransform.js";
import { SELECTION_COLOR, SELECTION_HANDLE_FILL } from "../../constants/editor.js";
import { usePrefersDark } from "../../hooks/usePrefersDark.js";

// The canvas cannot use a CSS variable, so a theme colour is read off the page.
const themeColor = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// A handle's edge is 1px in the light scheme, and that is how far a press on
// it reaches. The dark scheme's thicker edge must not widen it. (A touch
// screen has its own, wider reach: left as it is.)
const LIGHT_EDGE = 1;
const DARK_EDGE = 2;
const keepHandleReach = (anchor) => {
  if (anchor.hitStrokeWidth() === "auto") anchor.hitStrokeWidth(LIGHT_EDGE);
};

export function SelectionTransformer({
  selectedNode,
  selectedType,
  editing,
  transformerAnchorSize,
  keepRatioOnTransform = false,
  centeredScaling = false,
}) {
  const trRef = useRef(null);
  // Dark scheme: the theme's dark surface with its light ink for an edge,
  // the pair the knobs on a text, a sticker and the crop box have in 修圖.
  // The dark fill shows on a bright photo, the light edge on a dark one.
  const dark = usePrefersDark();
  const handle = useMemo(() => {
    const fill = dark && themeColor("--surface-2");
    const edge = dark && themeColor("--text");
    return fill && edge
      ? { anchorFill: fill, anchorStroke: edge, anchorStrokeWidth: DARK_EDGE }
      : { anchorFill: SELECTION_HANDLE_FILL, anchorStroke: SELECTION_COLOR, anchorStrokeWidth: LIGHT_EDGE };
  }, [dark]);

  useEffect(() => {
    if (!trRef.current) return;

    if (editing && selectedNode) {
      trRef.current.nodes([selectedNode]);
      trRef.current.getLayer()?.batchDraw();
      return;
    }

    trRef.current.nodes([]);
    trRef.current.getLayer()?.batchDraw();
  }, [editing, selectedNode, selectedType, keepRatioOnTransform, centeredScaling]);

  if (!editing || !selectedNode) return null;

  const isText = selectedType === "text";
  const isSticker = selectedType === "sticker";
  const isSlot = selectedType === "slot";
  const isImage = selectedType === "image";

  const enabledAnchors = isText
    ? ["middle-left", "middle-right"]
    : isSticker
      ? ["top-left", "top-right", "bottom-left", "bottom-right"]
      : [
          "top-left",
          "top-center",
          "top-right",
          "middle-left",
          "middle-right",
          "bottom-left",
          "bottom-center",
          "bottom-right",
        ];

  return (
    <Transformer
      ref={trRef}
      rotateEnabled
      keepRatio={isImage ? keepRatioOnTransform : false}
      centeredScaling={isImage || isSticker ? centeredScaling : false}
      shiftBehavior="default"
      rotationSnaps={ROTATION_SNAPS}
      rotationSnapTolerance={6}
      anchorSize={transformerAnchorSize}
      borderStroke={SELECTION_COLOR}
      {...handle}
      anchorStyleFunc={keepHandleReach}
      enabledAnchors={enabledAnchors}
      boundBoxFunc={(oldBox, newBox) => {
        if (isText && newBox.width < 120) return oldBox;
        if (isSlot && (newBox.width < 80 || newBox.height < 80)) return oldBox;
        if (!isText && !isSlot && (newBox.width < 40 || newBox.height < 40)) return oldBox;
        return newBox;
      }}
    />
  );
}
