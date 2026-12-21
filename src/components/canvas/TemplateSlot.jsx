import React, { memo, useEffect, useRef } from "react";
import { Rect, Text, Group, Image as KonvaImage } from "react-konva";
import { getSlotImageTransform } from "../../lib/slotImageTransform.js";
import { useCanvasImage } from "../../hooks/useImage.js";
import { SELECTION_COLOR } from "../../constants/editor.js";
import { clamp, clampDraggedPositionForRotatedBox, getSlotFrameStrokeWidth, getSlotLabel, getSnapResultForRotatedBox, normalizeRotation, roundedRectPath } from "../../lib/editorUtils.js";

// Further than this between press and release is a drag or a swipe, not a tap.
const TAP_SLOP = 8;

export const TemplateSlot = memo(function TemplateSlot({
  slot,
  sourceSlot,
  isSelected,
  onSelect,
  onPickPhoto,
  onChange,
  snapGuides,
  canvasW,
  canvasH,
  transformerAnchorSize = 18,
  editing = true,
  onInteractionChange,
  pushHistory,
  showContent = true,
  showFrame = true,
  showPlaceholder = true,
  showTransformer = true,
  showHitArea = true,
  interactive = true,
  registerSelectableNode,
  onSnapChange,
}) {
  const groupRef = useRef(null);
  const { image, paint } = useCanvasImage(slot.imageSrc, editing, slot.imageAdjust);
  const pressRef = useRef(null);
  const pointOf = (evt) => {
    const touch = evt?.changedTouches?.[0] || evt;
    return { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 };
  };
  const handlePress = (e) => {
    pressRef.current = (e.evt?.touches?.length || 1) > 1 ? null : pointOf(e.evt);
  };
  // An empty frame says "點一下放照片": a clean tap selects it and opens the
  // photos. A drag, a swipe or lifting from a pinch only selects.
  const handleSelect = (e) => {
    onSelect?.(slot.id);
    const press = pressRef.current;
    pressRef.current = null;
    if (slot.imageSrc || !press || !e?.evt) return;
    if (e.evt.touches?.length || (e.evt.button ?? 0) !== 0) return;
    const end = pointOf(e.evt);
    if (Math.hypot(end.x - press.x, end.y - press.y) > TAP_SLOP) return;
    onPickPhoto?.(slot.id);
  };

  useEffect(() => {
    if (!groupRef.current) return undefined;
    registerSelectableNode?.("slot", slot.id, groupRef.current);
    return () => registerSelectableNode?.("slot", slot.id, null);
  }, [slot.id, registerSelectableNode]);

  return (
    <>
      <Group
        ref={groupRef}
        listening={!slot.locked}
        _useStrictMode={slot.swapLayer === "base"}
        x={slot.x}
        y={slot.y}
        rotation={slot.rotation || 0}
        draggable={editing && interactive && slot.swapLayer !== "base"}
        onClick={editing && interactive ? handleSelect : undefined}
        onTap={editing && interactive ? handleSelect : undefined}
        onMouseDown={editing && interactive ? handlePress : undefined}
        onTouchStart={editing && interactive ? handlePress : undefined}
        onDragStart={() => {
          pushHistory?.();
          onInteractionChange?.(true);
        }}
        onDragMove={
          editing && interactive
            ? (e) => {
                const node = e.target;

                const snapped = getSnapResultForRotatedBox(
                  {
                    x: node.x(),
                    y: node.y(),
                    width: slot.width,
                    height: slot.height,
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
                  slot.width,
                  slot.height,
                  node.rotation(),
                  canvasW,
                  canvasH
                );

                node.position(nextPos);
              }
            : undefined
        }
        onDragEnd={
          editing && interactive
            ? (e) => {
                const node = e.target;
                onInteractionChange?.(false);
                onSnapChange?.({ vertical: [], horizontal: [] });
                onChange({
                  ...slot,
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
          editing && interactive
            ? () => {
                const node = groupRef.current;
                onInteractionChange?.(false);
                const next = {
                  ...slot,
                  x: node.x(),
                  y: node.y(),
                  rotation: normalizeRotation(node.rotation()),
                  width: Math.max(80, slot.width * node.scaleX()),
                  height: Math.max(80, slot.height * node.scaleY()),
                };
                node.scaleX(1);
                node.scaleY(1);
                onChange(next);
              }
            : undefined
        }
      >
        {showHitArea && (
          <Rect
            width={slot.width}
            height={slot.height}
            cornerRadius={slot.radius || 0}
            fill="rgba(255,255,255,0.001)"
            listening={editing && interactive}
          />
        )}

        {showContent && (
          <Group
            clipFunc={(ctx) => {
              roundedRectPath(ctx, slot.width, slot.height, slot.radius || 0);
            }}
          >
            <Rect
              width={slot.width}
              height={slot.height}
              fill={slot.fill || "rgba(255,255,255,0.06)"}
              cornerRadius={slot.radius || 0}
            />

            {image && (() => {
              const transform = getSlotImageTransform(image.width, image.height, slot, sourceSlot);
              return (
                <Group
                  x={transform.groupX}
                  y={transform.groupY}
                  rotation={transform.rotation}
                >
                  <KonvaImage
                    image={paint}
                    perfectDrawEnabled={false}
                    listening={false}
                    x={transform.imageX}
                    y={transform.imageY}
                    width={transform.width}
                    height={transform.height}
                  />
                </Group>
              );
            })()}
          </Group>
        )}

        {editing && showPlaceholder && !slot.imageSrc && (() => {
          // A dark pill with light text stays readable on any canvas colour.
          const label = getSlotLabel(slot);
          const hint = "點一下放照片";
          const fontSize = clamp(Math.min(slot.width, slot.height) * 0.085, 24, 64);
          const pillW = Math.min(slot.width - 24, Math.max(label.length, hint.length) * fontSize + fontSize * 1.6);
          const pillH = Math.min(slot.height - 24, fontSize * 3.6);
          return (
            <>
              <Rect
                width={slot.width}
                height={slot.height}
                cornerRadius={slot.radius || 0}
                fill="rgba(120,108,96,0.16)"
                listening={false}
              />
              <Rect
                x={12}
                y={12}
                width={Math.max(20, slot.width - 24)}
                height={Math.max(20, slot.height - 24)}
                cornerRadius={Math.max(8, (slot.radius || 0) - 8)}
                stroke="rgba(43,38,34,0.4)"
                strokeWidth={3}
                dash={[14, 10]}
                listening={false}
              />
              <Rect
                x={(slot.width - pillW) / 2}
                y={(slot.height - pillH) / 2}
                width={pillW}
                height={pillH}
                cornerRadius={Math.min(pillH / 2, fontSize * 0.9)}
                fill="rgba(30,26,23,0.78)"
                listening={false}
              />
              <Text
                x={(slot.width - pillW) / 2}
                y={(slot.height - pillH) / 2}
                width={pillW}
                height={pillH}
                text={`${label}\n${hint}`}
                align="center"
                verticalAlign="middle"
                lineHeight={1.4}
                fontSize={fontSize}
                fontStyle="bold"
                fill="#fff8f4"
                listening={false}
              />
            </>
          );
        })()}

        {showFrame && (
          <Rect
            width={slot.width}
            height={slot.height}
            cornerRadius={slot.radius || 0}
            stroke={isSelected ? SELECTION_COLOR : slot.stroke || "#ffffff"}
            strokeEnabled={getSlotFrameStrokeWidth(slot, isSelected) > 0}
            strokeWidth={getSlotFrameStrokeWidth(slot, isSelected)}
          />
        )}
      </Group>

    </>
  );
});
