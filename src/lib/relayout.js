// Carrying a person's work across a layout change: applying another template,
// or rebuilding the current one for a new ratio or slide count.

export const CUSTOM_FRAME_LABEL = "自訂圖框";
export const isCustomSlot = (slot) => slot.label === CUSTOM_FRAME_LABEL;

// Frames that show the same photo (the two halves of a swap pair) are one cell.
const cellKey = (slot) => (slot.swapGroup && slot.swapSource ? `${slot.swapGroup}:${slot.swapSource}` : slot.id);

// Photos already placed in `previousSlots` move into `nextSlots` in reading
// order. Crop settings are not carried: the new frame has a different shape.
export function carrySlotPhotos(previousSlots, nextSlots) {
  const photos = [];
  const seen = new Set();
  for (const slot of previousSlots) {
    const key = cellKey(slot);
    if (seen.has(key) || !slot.imageSrc) continue;
    seen.add(key);
    photos.push({ imageSrc: slot.imageSrc, imageName: slot.imageName });
  }
  if (!photos.length) return nextSlots;

  const assigned = new Map();
  return nextSlots.map((slot) => {
    const key = cellKey(slot);
    if (!assigned.has(key)) assigned.set(key, photos[assigned.size] || null);
    const photo = assigned.get(key);
    return photo ? { ...slot, ...photo } : slot;
  });
}

const TEXT_STYLE_KEYS = ["text", "fontFamily", "fontStyle", "fill", "align", "opacity"];

// When the same template is rebuilt, its text boxes come back in the same
// order, so wording and styling a person changed are copied onto the new ones.
export function carryManagedText(previousElements, nextElements) {
  const previousTexts = previousElements.filter((item) => item.type === "text");
  let index = 0;
  return nextElements.map((item) => {
    if (item.type !== "text") return item;
    const previous = previousTexts[index];
    index += 1;
    if (!previous) return item;
    const carried = {};
    for (const key of TEXT_STYLE_KEYS) if (previous[key] !== undefined) carried[key] = previous[key];
    return { ...item, ...carried };
  });
}

// Free objects keep their relative vertical position when the slide height changes.
export function scaleItemsY(items, previousHeight, nextHeight) {
  if (previousHeight === nextHeight || !(previousHeight > 0)) return items;
  const factor = nextHeight / previousHeight;
  return items.map((item) => {
    const height = Math.min(item.height ?? 0, nextHeight);
    const y = Math.max(0, Math.min((item.y || 0) * factor, nextHeight - height));
    return item.height === undefined ? { ...item, y } : { ...item, y, height };
  });
}

// Objects that start past the right edge of a canvas `canvasWidth` wide.
export const itemsBeyond = (items, canvasWidth) => items.filter((item) => (item.x || 0) >= canvasWidth);
