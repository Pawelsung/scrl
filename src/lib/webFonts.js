// Fonts that ship with the site and are downloaded only when a text uses
// them. Every one is under the SIL Open Font License 1.1 (see the matching
// @fontsource package). A text stores the CSS stack, so a project opened on
// another device names the same font and falls back to a similar device font
// while it loads or if it cannot be fetched.
export const WEB_FONTS = [
  {
    id: "noto-sans-tc",
    label: "思源黑體",
    family: "Noto Sans TC",
    group: "zh",
    weights: [400, 700],
    fallback: '"PingFang TC", "Microsoft JhengHei", sans-serif',
  },
  {
    id: "noto-serif-tc",
    label: "思源宋體",
    family: "Noto Serif TC",
    group: "zh",
    weights: [400, 700],
    fallback: '"Songti TC", PMingLiU, serif',
  },
  {
    id: "lxgw-wenkai-tc",
    label: "霞鶩文楷",
    family: "LXGW WenKai TC",
    group: "zh",
    weights: [400, 700],
    fallback: '"Kaiti TC", BiauKai, DFKai-SB, serif',
  },
  {
    id: "huninn",
    label: "粉圓",
    family: "Huninn",
    group: "zh",
    weights: [400],
    fallback: '"PingFang TC", "Microsoft JhengHei", sans-serif',
  },
  {
    id: "bebas-neue",
    label: "Bebas Neue",
    family: "Bebas Neue",
    group: "en",
    weights: [400],
    fallback: "Impact, Haettenschweiler, sans-serif",
  },
  {
    id: "playfair-display",
    label: "Playfair Display",
    family: "Playfair Display",
    group: "en",
    weights: [400, 700],
    fallback: "Georgia, serif",
  },
  {
    id: "montserrat",
    label: "Montserrat",
    family: "Montserrat",
    group: "en",
    weights: [400, 700],
    fallback: "Arial, Helvetica, sans-serif",
  },
  {
    id: "caveat",
    label: "Caveat",
    family: "Caveat",
    group: "en",
    weights: [400, 700],
    fallback: '"Comic Sans MS", cursive',
  },
];

export const fontStackOf = (font) => `"${font.family}", ${font.fallback}`;

// The first family in a CSS stack, without quotes.
export const firstFamily = (stack) =>
  String(stack || "")
    .split(",")[0]
    .trim()
    .replace(/^["']|["']$/g, "");

export const webFontOf = (stack) => {
  const family = firstFamily(stack).toLowerCase();
  if (!family) return null;
  return WEB_FONTS.find((font) => font.family.toLowerCase() === family) || null;
};

// Konva's fontStyle mixes weight and slant ("bold", "italic", "italic bold").
export const faceOf = (fontStyle) => {
  const words = String(fontStyle || "").toLowerCase().split(/\s+/);
  return {
    weight: words.includes("bold") ? 700 : 400,
    style: words.includes("italic") ? "italic" : "normal",
  };
};

// The nearest weight the font ships; the browser synthesises the rest
// (a bold Huninn is the 400 face made heavier).
export const availableWeight = (font, weight) =>
  font.weights.reduce((best, next) => (Math.abs(next - weight) < Math.abs(best - weight) ? next : best), font.weights[0]);

// One entry per downloadable face in use, with every character it has to
// draw. Hidden texts are left out: they are neither drawn nor exported.
export function fontRequests(elements) {
  const byKey = new Map();
  for (const item of elements || []) {
    if (item?.type !== "text" || item.hidden) continue;
    const font = webFontOf(item.fontFamily);
    if (!font) continue;
    const { weight, style } = faceOf(item.fontStyle);
    const key = `${font.id}/${weight}/${style}`;
    const entry = byKey.get(key) || { key, font, weight, style, chars: new Set() };
    for (const char of String(item.text || "")) {
      if (!/\s/.test(char)) entry.chars.add(char);
    }
    byKey.set(key, entry);
  }
  return [...byKey.values()].map(({ chars, ...entry }) => ({
    ...entry,
    // Something to measure even for an empty text, so the face itself loads.
    text: [...chars].sort().join("") || "A",
  }));
}

// The shorthand document.fonts.load and check expect.
export const fontQuery = ({ font, weight, style }) => `${style} ${weight} 32px "${font.family}"`;
