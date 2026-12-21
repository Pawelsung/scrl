import React, { useState } from "react";
import {
  ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Eye, EyeOff, Frame, Image, Lock, LockOpen, Sparkle, Type,
} from "lucide-react";
import { Section } from "../ui/Field";
import { IconButton } from "../ui/IconButton";

const TYPE_ICONS = { slot: Frame, image: Image, text: Type, sticker: Sparkle };

const rowKey = (row) => `${row.kind}:${row.id}`;

function LayerThumb({ row }) {
  if (row.thumbSrc) return <img src={row.thumbSrc} alt="" loading="lazy" />;
  const Icon = TYPE_ICONS[row.type] || Frame;
  return <Icon size={16} strokeWidth={1.8} aria-hidden="true" style={row.fill ? { color: row.fill } : undefined} />;
}

export default function LayersPanel({
  rows,
  selectedKey,
  currentPage,
  onSelect,
  onToggleHidden,
  onToggleLocked,
  onMoveSelected,
  onReorder,
}) {
  const [onlyCurrentPage, setOnlyCurrentPage] = useState(false);
  const [dragKey, setDragKey] = useState(null);
  const [dropKey, setDropKey] = useState(null);

  const shown = onlyCurrentPage ? rows.filter((row) => row.page === currentPage) : rows;
  const selectedIndex = rows.findIndex((row) => rowKey(row) === selectedKey);
  const hasSelection = selectedIndex >= 0;
  const atTop = selectedIndex === 0;
  const atBottom = selectedIndex === rows.length - 1;

  const endDrag = () => {
    setDragKey(null);
    setDropKey(null);
  };

  return (
    <div className="panel-body">
      <div className="callout">
        最上面的圖層蓋在最前面。隱藏的圖層不會出現在輸出結果裡；鎖定後在畫布上點不到，也不會被拖動。
      </div>

      <Section title="排列選取的圖層">
        <div className="layer-moves">
          <IconButton icon={ArrowUpToLine} label="置頂" showLabel disabled={!hasSelection || atTop} onClick={() => onMoveSelected("front")} />
          <IconButton icon={ArrowUp} label="上移一層" showLabel disabled={!hasSelection || atTop} onClick={() => onMoveSelected("up")} />
          <IconButton icon={ArrowDown} label="下移一層" showLabel disabled={!hasSelection || atBottom} onClick={() => onMoveSelected("down")} />
          <IconButton icon={ArrowDownToLine} label="置底" showLabel disabled={!hasSelection || atBottom} onClick={() => onMoveSelected("back")} />
        </div>
        {!hasSelection && rows.length > 0 && <p className="field-hint">先在下面點一個圖層，或在畫布上選取物件。</p>}
      </Section>

      <Section title={`圖層（${rows.length}）`}>
        <label className="switch-row">
          <span>只看目前這一張（第 {currentPage} 張）</span>
          <input type="checkbox" role="switch" checked={onlyCurrentPage} onChange={(e) => setOnlyCurrentPage(e.target.checked)} />
        </label>

        {shown.length ? (
          <ul className="layer-list">
            {shown.map((row) => {
              const key = rowKey(row);
              const isSelected = key === selectedKey;
              const unavailable = row.hidden || row.locked;
              const name = row.detail ? `${row.label}「${row.detail}」` : row.label;
              const state = [row.hidden ? "已隱藏" : null, row.locked ? "已鎖定" : null].filter(Boolean).join("、");
              return (
                <li
                  key={key}
                  className={[
                    "layer-item",
                    isSelected ? "is-selected" : "",
                    row.hidden ? "is-hidden" : "",
                    dropKey === key && dragKey !== key ? "is-drop-target" : "",
                  ].filter(Boolean).join(" ")}
                  draggable={!row.locked}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", key);
                    setDragKey(key);
                  }}
                  onDragOver={(e) => {
                    if (!dragKey) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dropKey !== key) setDropKey(key);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = rows.find((candidate) => rowKey(candidate) === dragKey);
                    if (from && dragKey !== key) onReorder(from, row);
                    endDrag();
                  }}
                  onDragEnd={endDrag}
                >
                  <button
                    type="button"
                    className="layer-item__select"
                    onClick={() => onSelect(row)}
                    disabled={unavailable}
                    aria-current={isSelected ? "true" : undefined}
                    aria-label={`選取${name}，第 ${row.page} 張${state ? `，${state}` : ""}`}
                  >
                    <span className="layer-item__thumb">
                      <LayerThumb row={row} />
                    </span>
                    <span className="layer-item__text">
                      <strong>{row.detail || row.label}</strong>
                      <small>{row.detail ? `${row.label} · 第 ${row.page} 張` : `第 ${row.page} 張`}</small>
                    </span>
                  </button>
                  <IconButton
                    icon={row.hidden ? EyeOff : Eye}
                    label={row.hidden ? `顯示${name}` : `隱藏${name}`}
                    active={row.hidden}
                    tooltipAlign="end"
                    onClick={() => onToggleHidden(row)}
                  />
                  <IconButton
                    icon={row.locked ? Lock : LockOpen}
                    label={row.locked ? `解除鎖定${name}` : `鎖定${name}`}
                    active={row.locked}
                    tooltipAlign="end"
                    onClick={() => onToggleLocked(row)}
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="field-hint">
            {rows.length ? "這一張沒有圖層。關掉上面的開關可以看到全部。" : "還沒有圖層。加入照片、文字或貼紙後會列在這裡。"}
          </p>
        )}
      </Section>
    </div>
  );
}
