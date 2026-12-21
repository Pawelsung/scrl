import React, { useState } from "react";
import { BookmarkPlus, Loader2, RefreshCw, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { NumericSlider } from "../../components/inspector/NumericSlider";
import { Section } from "../../components/ui/Field";
import { BACKDROP_COLORS, BACKDROP_MODES, BEAUTY_FIELDS, EYE_SHADOW_COLORS, LIP_COLORS, NEUTRAL_BEAUTY, SKIN_TONES, applyOneTap, isNeutralBeauty, isOneTapApplied } from "../engine/params.js";
import { MAX_RECIPES, addRecipe, applyRecipe, loadRecipes, removeRecipe, sameBeauty, saveRecipes } from "../recipes.js";

const storage = () => (typeof window === "undefined" ? null : window.localStorage);

const GROUPS = [
  { title: "膚質", fields: ["blemish", "smooth", "whiten", "tone", "wrinkle", "darkCircle", "eyeBag"] },
  { title: "五官", fields: ["eyeBright", "teeth"] },
  { title: "臉型", fields: ["slim", "smallFace", "smallHead", "bigEye", "nose", "chin", "doubleChin", "forehead", "mouth"] },
  { title: "妝容", fields: ["lip", "blush", "brow", "eyeliner", "lash", "eyeShadow", "contour"] },
  { title: "背景", fields: ["bgBlur"] },
];

const fieldById = new Map(BEAUTY_FIELDS.map((field) => [field.id, field]));

// status: "loading" | "ready" | "none" | "error"
export default function BeautyPanel({ beauty, onChange, status, onRetry }) {
  const [recipes, setRecipes] = useState(() => loadRecipes(storage()));
  const [recipeNote, setRecipeNote] = useState("");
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
        <span>這張照片裡找不到臉，美顏用不上。調整和濾鏡照常可以用。</span>
      </div>
    );
  }

  // The lipstick shade alone changes nothing, so it does not count.
  const changed = BEAUTY_FIELDS.some((field) => beauty[field.id] !== 0) || beauty.bgMode !== "none";
  const current = recipes.find((entry) => sameBeauty(entry.beauty, beauty));
  const keepRecipes = (next, done) => {
    setRecipes(next);
    setRecipeNote(saveRecipes(storage(), next) ? done : "這個裝置不讓網站存資料，配方關掉頁面後會消失。");
  };
  return (
    <div className="panel-body">
      <Section title="快速">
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
        {current ? (
          <button type="button" className="btn btn--small" onClick={() => keepRecipes(removeRecipe(recipes, current.id), `已刪除「${current.name}」。`)}>
            <Trash2 strokeWidth={1.8} size={14} aria-hidden="true" />
            刪除「{current.name}」
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--small"
            disabled={isNeutralBeauty(beauty) || recipes.length >= MAX_RECIPES}
            onClick={() => keepRecipes(addRecipe(recipes, beauty, `r${Date.now().toString(36)}`), "已存成配方，下一張照片點一下就能套用。")}
          >
            <BookmarkPlus strokeWidth={1.8} size={14} aria-hidden="true" />
            把目前設定存成配方
          </button>
        )}
        <span className="field-hint" role="status">
          {recipeNote || (recipes.length >= MAX_RECIPES && !current ? `最多 ${MAX_RECIPES} 個配方，請先刪除不需要的。` : "配方只存在這個裝置，只記數值、不存照片。")}
        </span>
      </Section>
      {GROUPS.map((group, index) => (
        <Section
          key={group.title}
          title={group.title}
          action={index === 0 ? (
            <button type="button" className="btn btn--small" disabled={!changed} onClick={() => onChange({ ...NEUTRAL_BEAUTY }, "beauty:reset")}>
              <RotateCcw strokeWidth={1.8} size={14} aria-hidden="true" />
              全部歸零
            </button>
          ) : null}
        >
          {group.fields.map((id) => {
            const field = fieldById.get(id);
            return (
              <NumericSlider
                key={id}
                label={field.label}
                min={field.min}
                max={field.max}
                value={beauty[id]}
                onChange={(next) => onChange({ ...beauty, [id]: next }, `beauty:${id}`)}
              />
            );
          })}
          {group.title === "膚質" && beauty.tone > 0 && (
            <div className="chip-row" role="group" aria-label="膚色色調">
              {SKIN_TONES.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`chip ${entry.id === beauty.toneColor ? "is-active" : ""}`}
                  aria-pressed={entry.id === beauty.toneColor}
                  onClick={() => onChange({ ...beauty, toneColor: entry.id }, "beauty:toneColor")}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          )}
          {group.title === "妝容" && beauty.eyeShadow > 0 && (
            <div className="chip-row" role="group" aria-label="眼影顏色">
              {EYE_SHADOW_COLORS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`chip ${entry.id === beauty.eyeShadowColor ? "is-active" : ""}`}
                  aria-pressed={entry.id === beauty.eyeShadowColor}
                  onClick={() => onChange({ ...beauty, eyeShadowColor: entry.id }, "beauty:eyeShadowColor")}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          )}
          {group.title === "背景" && (
            <>
              <div className="chip-row" role="group" aria-label="去背">
                {BACKDROP_MODES.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`chip ${entry.id === beauty.bgMode ? "is-active" : ""}`}
                    aria-pressed={entry.id === beauty.bgMode}
                    onClick={() => onChange({ ...beauty, bgMode: entry.id }, "beauty:bgMode")}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
              {beauty.bgMode === "color" && (
                <div className="chip-row" role="group" aria-label="背景顏色">
                  {BACKDROP_COLORS.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className={`chip ${entry.id === beauty.bgColor ? "is-active" : ""}`}
                      aria-pressed={entry.id === beauty.bgColor}
                      onClick={() => onChange({ ...beauty, bgColor: entry.id }, "beauty:bgColor")}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
              )}
              <span className="field-hint">
                {beauty.bgMode === "clear" ? "透明背景要用 PNG 輸出才留得住；用 JPEG 會變成黑色。" : "去背會把人以外的地方換掉。髮絲邊緣比較粗，背景單純的照片效果最好。"}
              </span>
            </>
          )}
          {group.title === "妝容" && beauty.lip > 0 && (
            <div className="chip-row" role="group" aria-label="口紅顏色">
              {LIP_COLORS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`chip ${entry.id === beauty.lipColor ? "is-active" : ""}`}
                  aria-pressed={entry.id === beauty.lipColor}
                  onClick={() => onChange({ ...beauty, lipColor: entry.id }, "beauty:lipColor")}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          )}
        </Section>
      ))}
    </div>
  );
}
