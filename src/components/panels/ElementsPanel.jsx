import React, { useCallback, useEffect, useState } from "react";
import { Circle, Diamond, Frame, Heart, RectangleHorizontal, Sparkle, Star, Triangle, Type } from "lucide-react";
import { Section } from "../ui/Field";
import { STICKER_PACKS, getLoadedStickerPack, loadStickerPack } from "../../stickers/index.js";
import { useStickerPacksVersion } from "../../stickers/useStickerPack.js";

const STICKER_ICONS = {
  tape: RectangleHorizontal,
  star: Star,
  circle: Circle,
  heart: Heart,
  diamond: Diamond,
  triangle: Triangle,
  spark: Sparkle,
};

// The real artwork, small. The path is filled, so it follows the tile's text colour.
function PackThumb({ sticker }) {
  return (
    <svg
      className="sticker-tile__art"
      viewBox={`0 0 ${sticker.viewBox[0]} ${sticker.viewBox[1]}`}
      aria-hidden="true"
      focusable="false"
    >
      <path d={sticker.d} fill="currentColor" fillRule={sticker.fillRule || "nonzero"} />
    </svg>
  );
}

function PackSection({ info, pack, failed, onRetry, onAdd }) {
  return (
    <Section title={info.name}>
      {pack ? (
        <div className="sticker-grid">
          {pack.stickers.map((sticker) => (
            <button
              key={sticker.id}
              type="button"
              className="sticker-tile sticker-tile--pack"
              aria-label={sticker.name}
              title={sticker.name}
              onClick={() => onAdd(pack, sticker)}
            >
              <PackThumb sticker={sticker} />
            </button>
          ))}
        </div>
      ) : failed ? (
        <div className="callout" role="status">
          <span>「{info.name}」沒有載入成功，請確認網路連線。</span>
          <button type="button" className="btn btn--small" onClick={() => onRetry(info.id)}>
            重試
          </button>
        </div>
      ) : (
        <p className="sticker-status" role="status">載入中…</p>
      )}
    </Section>
  );
}

// Every pack, one section each. The packs are only downloaded once this is
// shown. onAdd(pack, sticker) is called with the pack's data and the entry.
export function StickerPackSections({ onAdd }) {
  // Re-render as packs arrive.
  useStickerPacksVersion();
  const [failed, setFailed] = useState({});

  const fetchPack = useCallback((packId) => {
    setFailed((prev) => (prev[packId] ? { ...prev, [packId]: false } : prev));
    loadStickerPack(packId).catch(() => setFailed((prev) => ({ ...prev, [packId]: true })));
  }, []);

  useEffect(() => {
    STICKER_PACKS.forEach((info) => {
      if (!getLoadedStickerPack(info.id)) fetchPack(info.id);
    });
  }, [fetchPack]);

  return STICKER_PACKS.map((info) => (
    <PackSection
      key={info.id}
      info={info}
      pack={getLoadedStickerPack(info.id)}
      failed={!!failed[info.id]}
      onRetry={fetchPack}
      onAdd={onAdd}
    />
  ));
}

export default function ElementsPanel({ stickers, onAddText, onAddFrame, onAddSticker, onAddPackSticker }) {
  return (
    <div className="panel-body">
      <div className="tile-row">
        <button type="button" className="tile" onClick={onAddText}>
          <Type size={22} strokeWidth={1.8} aria-hidden="true" />
          <span>文字</span>
        </button>
        <button type="button" className="tile" onClick={onAddFrame}>
          <Frame size={22} strokeWidth={1.8} aria-hidden="true" />
          <span>圖框</span>
        </button>
      </div>

      <Section title="基本形狀">
        <div className="sticker-grid">
          {stickers.map((sticker) => {
            const Icon = STICKER_ICONS[sticker.stickerType] || Star;
            return (
              <button key={sticker.id} type="button" className="sticker-tile" onClick={() => onAddSticker(sticker)}>
                <Icon size={24} strokeWidth={1.8} aria-hidden="true" />
                <span>{sticker.name}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <StickerPackSections onAdd={onAddPackSticker} />
    </div>
  );
}
