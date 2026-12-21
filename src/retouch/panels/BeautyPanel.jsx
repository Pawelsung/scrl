import React, { useEffect, useState } from "react";
import { BookmarkPlus, ChevronDown, Loader2, RefreshCw, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Segmented } from "../../components/ui/Segmented";
import { DEFAULT_SHADE_STRENGTH, EYE_SHADOW_COLORS, FACE_BEAUTY_FIELDS, LIP_COLORS, NEUTRAL_BEAUTY, SKIN_TONES, applyOneTap, isOneTapApplied } from "../engine/params.js";
import { MAX_RECIPES, addRecipe, applyRecipe, loadRecipes, removeRecipe, sameBeauty, saveRecipes } from "../recipes.js";

const storage = () => (typeof window === "undefined" ? null : window.localStorage);

// 快速 holds one-tap beauty, the recipes and the reset; the others are sliders.
const GROUPS = [
  { id: "quick", title: "快速" },
  { id: "skin", title: "膚質", fields: ["blemish", "smooth", "whiten", "tone", "wrinkle", "darkCircle", "eyeBag"] },
  { id: "features", title: "五官", fields: ["eyeBright", "bigEye", "nose", "mouth", "teeth"] },
  { id: "shape", title: "臉型", fields: ["slim", "smallFace", "smallHead", "chin", "doubleChin", "forehead"] },
  { id: "makeup", title: "妝容", fields: ["lip", "blush", "brow", "eyeliner", "lash", "eyeShadow", "contour"] },
];
const SLIDER_GROUPS = GROUPS.filter((group) => group.fields);
const GROUP_OPTIONS = GROUPS.map((group) => ({ value: group.id, label: group.title }));

// The sliders that come with a shade, shown right under the slider.
const SHADES = {
  tone: { list: SKIN_TONES, key: "toneColor", label: "膚色色調" },
  lip: { list: LIP_COLORS, key: "lipColor", label: "口紅顏色" },
  eyeShadow: { list: EYE_SHADOW_COLORS, key: "eyeShadowColor", label: "眼影顏色" },
};

const fieldById = new Map(FACE_BEAUTY_FIELDS.map((field) => [field.id, field]));

// The colour shown on a shade's chip is the one the engine uses. Lipstick and
// eye shadow are colours already; a skin tone is a gain on the skin's own
// colour, so its dot is a mid skin colour with that gain at full strength.
const SKIN_SAMPLE = [226, 184, 160];
const shadeCss = (entry) => `rgb(${(entry.rgb || SKIN_SAMPLE.map((value, i) => Math.min(255, Math.round(value * entry.gain[i])))).join(", ")})`;

// What was last open survives the panel closing and the photo changing, the
// way the editor's own session does: a phone shows one group and one slider,
// a desktop one open group.
const remembered = {
  group: "quick",
  item: Object.fromEntries(SLIDER_GROUPS.map((group) => [group.id, group.fields[0]])),
  open: "quick",
};

// Background blur and the backdrop belong to the background tool: a reset
// here leaves them as they are.
const resetFace = (beauty) => ({ ...NEUTRAL_BEAUTY, bgBlur: beauty.bgBlur, bgMode: beauty.bgMode, bgColor: beauty.bgColor });

function ShadeChips({ id, beauty, onChange, compact }) {
  const shade = SHADES[id];
  if (!shade) return null;
  return (
    <div className={`chip-row ${compact ? "retouch-beauty__row" : ""}`} role="group" aria-label={shade.label}>
      {shade.list.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className={`chip retouch-shade ${entry.id === beauty[shade.key] ? "is-active" : ""}`}
          aria-pressed={entry.id === beauty[shade.key]}
          onClick={() => onChange({ ...beauty, [shade.key]: entry.id, ...(beauty[id] === 0 ? { [id]: DEFAULT_SHADE_STRENGTH } : {}) }, `beauty:${shade.key}`)}
        >
          <span className="retouch-shade__dot" style={{ background: shadeCss(entry) }} aria-hidden="true" />
          {entry.label}
        </button>
      ))}
    </div>
  );
}

// A shade row sits right under its own slider, held closer than the next
// field, so on desktop it does not read as part of the slider above it.
function BeautySlider({ id, beauty, onChange, compact = false }) {
  const field = fieldById.get(id);
  const slider = (
    <NumericSlider
      label={field.label}
      min={field.min}
      max={field.max}
      value={beauty[id]}
      onChange={(next) => onChange({ ...beauty, [id]: next }, `beauty:${id}`)}
    />
  );
  if (!SHADES[id]) return slider;
  return (
    <div className="retouch-beauty__item">
      {slider}
      <ShadeChips id={id} beauty={beauty} onChange={onChange} compact={compact} />
    </div>
  );
}

function QuickPane({ beauty, onChange }) {
  const [recipes, setRecipes] = useState(() => loadRecipes(storage()));
  const [recipeNote, setRecipeNote] = useState("");
  // The shades alone change nothing, so they do not count.
  const faceChanged = FACE_BEAUTY_FIELDS.some((field) => beauty[field.id] !== 0);
  const current = recipes.find((entry) => sameBeauty(entry.beauty, beauty));
  const full = recipes.length >= MAX_RECIPES;
  const keepRecipes = (next, done) => {
    setRecipes(next);
    setRecipeNote(saveRecipes(storage(), next) ? done : "這個裝置不讓網站存資料，配方關掉頁面後會消失。");
  };
  // Saving needs something to save; with nothing set and no recipe kept, the
  // recipe row is left out instead of showing a button that cannot be used.
  const canOfferSave = faceChanged && !current;
  const hint = recipeNote || (canOfferSave ? (full ? `最多 ${MAX_RECIPES} 個配方，請先刪除不需要的。` : "配方只存在這個裝置，只記數值、不存照片。") : "");
  return (
    <>
      <button type="button" className="btn btn--block" disabled={isOneTapApplied(beauty)} onClick={() => onChange(applyOneTap(beauty), "beauty:oneTap")}>
        <Sparkles strokeWidth={1.8} size={16} aria-hidden="true" />
        一鍵美顏
      </button>
      <span className="field-hint">套用一組自然的膚質設定，不會動臉型。之後可以再逐項調整。</span>
      {recipes.length > 0 && (
        <div className="chip-row" role="group" aria-label="我的配方">
          {recipes.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`chip ${entry === current ? "is-active" : ""}`}
              aria-pressed={entry === current}
              onClick={() => onChange(applyRecipe(entry, beauty), "beauty:recipe")}
            >
              {entry.name}
            </button>
          ))}
        </div>
      )}
      <div className="retouch-beauty__actions">
        {current ? (
          <button type="button" className="btn btn--small" onClick={() => keepRecipes(removeRecipe(recipes, current.id), `已刪除「${current.name}」。`)}>
            <Trash2 strokeWidth={1.8} size={14} aria-hidden="true" />
            刪除「{current.name}」
          </button>
        ) : canOfferSave ? (
          <button
            type="button"
            className="btn btn--small"
            disabled={full}
            onClick={() => keepRecipes(addRecipe(recipes, beauty, `r${Date.now().toString(36)}`), "已存成配方，下一張照片點一下就能套用。")}
          >
            <BookmarkPlus strokeWidth={1.8} size={14} aria-hidden="true" />
            把目前設定存成配方
          </button>
        ) : null}
        <button type="button" className="btn btn--small" disabled={!faceChanged} onClick={() => onChange(resetFace(beauty), "beauty:reset")}>
          <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
          美顏全部歸零
        </button>
      </div>
      {/* Always mounted, so a note that appears is read out; empty, it is
          taken out of the layout instead of leaving a gap. */}
      <span className={hint ? "field-hint" : "sr-only"} role="status">
        {hint}
      </span>
    </>
  );
}

// Phone: the groups on top, the items of one group below (wrapping onto as
// many rows as they need, so none is hidden), one slider at a time.
function CompactBeauty({ beauty, onChange }) {
  const [group, setGroup] = useState(remembered.group);
  const [items, setItems] = useState(remembered.item);
  const current = GROUPS.find((entry) => entry.id === group) || GROUPS[0];
  const item = items[current.id];
  useEffect(() => {
    remembered.group = group;
    remembered.item = items;
  }, [group, items]);
  return (
    <div className="panel-body retouch-beauty">
      {/* The groups stay on top while a taller group (快速 with recipes, or a
          short phone) scrolls under them. */}
      <div className="retouch-beauty__groups">
        <Segmented label="美顏分類" options={GROUP_OPTIONS} value={current.id} onChange={setGroup} />
      </div>
      <div className="retouch-beauty__pane">
        {current.fields ? (
          <>
            <div className="chip-row retouch-beauty__row" role="group" aria-label={`${current.title}項目`}>
              {current.fields.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`chip ${id === item ? "is-active" : ""}`}
                  aria-pressed={id === item}
                  onClick={() => setItems((prev) => ({ ...prev, [current.id]: id }))}
                >
                  {fieldById.get(id).label}
                  {beauty[id] !== 0 && (
                    <>
                      <span className="selection-chip__dot retouch-beauty__dot" aria-hidden="true" />
                      <span className="sr-only">（已調整）</span>
                    </>
                  )}
                </button>
              ))}
            </div>
            <BeautySlider key={item} id={item} beauty={beauty} onChange={onChange} compact />
          </>
        ) : (
          <QuickPane beauty={beauty} onChange={onChange} />
        )}
      </div>
    </div>
  );
}

// Desktop: every group folds; one is open at a time.
function GroupedBeauty({ beauty, onChange }) {
  const [open, setOpen] = useState(remembered.open);
  useEffect(() => {
    remembered.open = open;
  }, [open]);
  return (
    <div className="panel-body retouch-beauty">
      {GROUPS.map((group) => {
        const expanded = open === group.id;
        const count = group.fields ? group.fields.filter((id) => beauty[id] !== 0).length : 0;
        const bodyId = `retouch-beauty-${group.id}`;
        return (
          <section key={group.id} className="section retouch-beauty__group">
            {/* The section heading as Section writes it, with the button that
                opens the group inside it. */}
            <div className="section__head">
              <h3 className="retouch-beauty__heading">
                <button type="button" className="retouch-beauty__toggle" aria-expanded={expanded} aria-controls={bodyId} onClick={() => setOpen(expanded ? null : group.id)}>
                  <span>{group.title}</span>
                  {count > 0 && <span className="retouch-beauty__count">已調 {count} 項</span>}
                  <ChevronDown className="retouch-beauty__chevron" size={16} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </h3>
            </div>
            {expanded && (
              <div id={bodyId} className="retouch-beauty__fields">
                {group.fields ? group.fields.map((id) => <BeautySlider key={id} id={id} beauty={beauty} onChange={onChange} />) : <QuickPane beauty={beauty} onChange={onChange} />}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

// status: "loading" | "ready" | "none" | "error"
export default function BeautyPanel({ beauty, onChange, status, onRetry, compact = false }) {
  if (status === "loading" || status === "idle") {
    return (
      <div className="empty-state" role="status">
        <Loader2 className="spin" strokeWidth={1.8} size={24} aria-hidden="true" />
        <span>正在找照片裡的臉…</span>
        <span className="field-hint">第一次使用要先下載辨識工具，之後就不用再等。照片不會上傳。</span>
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="panel-body">
        <div className="callout callout--warning" role="alert">
          <span>美顏沒有準備好，請檢查網路後再試一次。</span>
          <button type="button" className="btn btn--small" onClick={onRetry}>
            <RefreshCw strokeWidth={1.8} size={14} aria-hidden="true" />
            重試
          </button>
        </div>
      </div>
    );
  }
  if (status === "none") {
    return (
      <div className="empty-state">
        <span>這張照片裡找不到臉，美顏用不上。調色和濾鏡照常可以用。</span>
      </div>
    );
  }
  return compact ? <CompactBeauty beauty={beauty} onChange={onChange} /> : <GroupedBeauty beauty={beauty} onChange={onChange} />;
}
