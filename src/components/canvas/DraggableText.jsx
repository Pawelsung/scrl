import React, { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Rect, Text } from "react-konva";
import { clampDraggedPositionForRotatedBox, getSnapResultForRotatedBox, normalizeRotation } from "../../lib/editorUtils.js";

export const DraggableText = memo(function DraggableText({
  item,
  isSelected,
  onSelect,
  onChange,
  snapGuides,
  canvasW,
  canvasH,
  transformerAnchorSize = 18,
  editing = true,
  onInteractionChange,
  pushHistory,
  registerSelectableNode,
  onSnapChange,
  fontEpoch = 0,
}) {
  const textRef = useRef(null);
  const bgRef = useRef(null);
  const handleSelect = () => onSelect?.(item.id);
  const hasBackground = !!item.bgColor;
  const bgPad = Math.round(item.fontSize * 0.32);
  const strokeWidth = item.strokeWidth || 0;
  const [textHeight, setTextHeight] = useState(item.fontSize);

  // Konva measures a text when its attributes change, not when a font
  // arrives; a downloaded font would otherwise keep the fallback's line
  // breaks and width. Runs before the plate below reads the height.
  useLayoutEffect(() => {
    const node = textRef.current;
    if (!fontEpoch || !node || typeof node._setTextData !== "function") return;
    node._setTextData();
    const transformer = node.getStage()?.findOne("Transformer");
    if (transformer?.nodes().includes(node)) transformer.forceUpdate();
    node.getLayer()?.batchDraw();
  }, [fontEpoch]);

  // The text sets its own height, so the backing plate is measured from it.
  useLayoutEffect(() => {
    if (!hasBackground || !textRef.current) return;
    const next = textRef.current.height();
    setTextHeight((previous) => (Math.abs(previous - next) < 0.5 ? previous : next));
  });

  // Keeps the plate glued to the text while Konva moves the node directly.
  const syncBackground = (node) => {
    bgRef.current?.setAttrs({ x: node.x(), y: node.y(), rotation: node.rotation(), scaleX: node.scaleX(), scaleY: node.scaleY() });
  };

  useEffect(() => {
    if (!textRef.current) return undefined;
    registerSelectableNode?.("element", item.id, textRef.current);
    return () => registerSelectableNode?.("element", item.id, null);
  }, [item.id, registerSelectableNode]);

  return (
    <>
      {editing && !item.locked && (
        <Rect
          x={item.x}
          y={item.y}
          offsetX={18}
          offsetY={18}
          rotation={item.rotation || 0}
          width={item.width + 36}
          height={Math.max(item.fontSize * 1.8, 56)}
          fill="rgba(255,255,255,0.001)"
          listening
          onClick={handleSelect}
          onTap={handleSelect}
        />
      )}

      {hasBackground && (
        <Rect
          ref={bgRef}
          x={item.x}
          y={item.y}
          offsetX={bgPad}
          offsetY={bgPad}
          rotation={item.rotation || 0}
          width={(item.width || 400) + bgPad * 2}
          height={textHeight + bgPad * 2}
          cornerRadius={Math.round(item.fontSize * 0.22)}
          fill={item.bgColor}
          opacity={item.opacity ?? 1}
          listening={false}
        />
      )}

      <Text
        ref={textRef}
        listening={!item.locked}
        x={item.x}
        y={item.y}
        rotation={item.rotation || 0}
        text={item.text}
        width={item.width || 400}
        fontSize={item.fontSize}
        fontStyle={item.fontStyle || "normal"}
        fontFamily={item.fontFamily || "Inter, system-ui, sans-serif"}
        fill={item.fill || "#111111"}
        align={item.align || "left"}
        lineHeight={item.lineHeight || 1}
        letterSpacing={item.letterSpacing || 0}
        stroke={strokeWidth > 0 ? item.strokeColor || "#ffffff" : undefined}
        strokeWidth={strokeWidth}
        strokeEnabled={strokeWidth > 0}
        fillAfterStrokeEnabled
        lineJoin="round"
        onTransform={(e) => syncBackground(e.target)}
        opacity={item.opacity ?? 1}
        draggable={editing}
        onClick={editing ? handleSelect : undefined}
        onTap={editing ? handleSelect : undefined}
        onDragStart={() => {
          pushHistory?.();
          onInteractionChange?.(true);
        }}
        onDragMove={
          editing
            ? (e) => {
                const node = e.target;

                const snapped = getSnapResultForRotatedBox(
                  {
                    x: node.x(),
                    y: node.y(),
                    width: item.width || 400,
                    height: item.fontSize * 1.6,
                    rotation: node.rotation(),
                  },
                  snapGuides
                );
                onSnapChange?.({
                  vertical: snapped.vertical != null ? [snapped.vertical] : [],
                  horizontal: snapped.horizontal != null ? [snapped.horizontal] : [],
                });

                const nextPos = clampDraggedPositionForRotatedBox(
                  node.x() + snapped.dx,
                  node.y() + snapped.dy,
                  item.width || 400,
                  item.fontSize * 1.6,
                  node.rotation(),
                  canvasW,
                  canvasH
                );

                node.position(nextPos);
                syncBackground(node);
              }
            : undefined
        }
        onDragEnd={
          editing
            ? (e) => {
                const node = e.target;
                onInteractionChange?.(false);
                onSnapChange?.({ vertical: [], horizontal: [] });
                onChange({
                  ...item,
                  x: node.x(),
                  y: node.y(),
                  rotation: normalizeRotation(node.rotation()),
                  snapV: null,
                  snapH: null,
                });
              }
            : undefined
        }
        onTransformStart={() => {
          pushHistory?.();
          onInteractionChange?.(true);
        }}
        onTransformEnd={
          editing
            ? () => {
                const node = textRef.current;
                const scaleX = node.scaleX();
                const nextWidth = Math.max(120, (item.width || 400) * scaleX);

                node.scaleX(1);
                node.scaleY(1);
                syncBackground(node);
                onInteractionChange?.(false);

                onChange({
                  ...item,
                  x: node.x(),
                  y: node.y(),
                  width: nextWidth,
                  rotation: normalizeRotation(node.rotation()),
                });
              }
            : undefined
        }
      />
    </>
  );
});
