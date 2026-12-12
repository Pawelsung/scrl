// Layer list logic, kept free of React so it can be tested directly.
// `order` is the editor's layerOrder: { kind, id } entries, bottom first.

import { getSelectedTypeLabel } from "./editorUtils.js";

const sameLayer = (entry, kind, id) => entry.kind === kind && entry.id === id;

// Moves one layer: "up"/"down" by one step, "front"/"back" to either end, or
// to an exact index. Returns the same array when nothing would change.
export function moveLayer(order, kind, id, target) {
  const from = order.findIndex((entry) => sameLayer(entry, kind, id));
  if (from < 0) return order;
  const last = order.length - 1;
  const to =
    target === "up" ? from + 1
    : target === "down" ? from - 1
    : target === "front" ? last
    : target === "back" ? 0
    : target;
  if (!Number.isInteger(to) || to < 0 || to > last || to === from) return order;
  const next = [...order];
  const [entry] = next.splice(from, 1);
  next.splice(to, 0, entry);
  return next;
}

// Drops the dragged layer onto another one in the list, taking its place. The
// list is shown top first, but the result is a position in `order` either way.
export function moveLayerOnto(order, kind, id, targetKind, targetId) {
  const to = order.findIndex((entry) => sameLayer(entry, targetKind, targetId));
  return to < 0 ? order : moveLayer(order, kind, id, to);
}

const TEXT_PREVIEW_LENGTH = 24;

function describeText(item) {
  const text = typeof item.text === "string" ? item.text.replace(/\s+/g, " ").trim() : "";
  return text.length > TEXT_PREVIEW_LENGTH ? `${text.slice(0, TEXT_PREVIEW_LENGTH)}…` : text;
}

// The rows of the layer list, top layer first. Objects the canvas does not
// draw (a legacy element type) are left out.
// `stickerName(item)` may supply the name of a pack sticker; without one (the
// pack has not loaded yet) it is just "貼紙".
export function describeLayers(order, elements, slots, { singleW, slides, stickerName }) {
  const elementById = new Map(elements.map((item) => [item.id, item]));
  const slotById = new Map(slots.map((slot) => [slot.id, slot]));
  const rows = [];

  for (const entry of order) {
    const isSlot = entry.kind === "slot";
    const object = isSlot ? slotById.get(entry.id) : elementById.get(entry.id);
    if (!object || (!isSlot && object.type === "frameRect")) continue;
    const centerX = object.x + (object.width || 0) / 2;
    rows.push({
      kind: entry.kind,
      id: entry.id,
      type: isSlot ? "slot" : object.type,
      label:
        (!isSlot && object.type === "sticker" && object.stickerType === "pack" && stickerName?.(object)) ||
        getSelectedTypeLabel(isSlot ? null : object, isSlot ? object : null),
      detail: !isSlot && object.type === "text" ? describeText(object) : "",
      thumbSrc: (isSlot ? object.imageSrc : object.type === "image" ? object.src : null) || null,
      fill: !isSlot && object.type === "sticker" ? object.fill || null : null,
      page: Math.min(Math.max(Math.floor(centerX / singleW), 0), Math.max(slides - 1, 0)) + 1,
      hidden: !!object.hidden,
      locked: !!object.locked,
    });
  }
  return rows.reverse();
}

// Hidden and locked objects cannot be selected, on the canvas or from the keyboard.
export const isSelectable = (object) => !!object && !object.hidden && !object.locked;
