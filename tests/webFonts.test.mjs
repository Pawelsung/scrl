import test from "node:test";
import assert from "node:assert/strict";
import {
  WEB_FONTS,
  availableWeight,
  faceOf,
  firstFamily,
  fontQuery,
  fontRequests,
  fontStackOf,
  webFontOf,
} from "../src/lib/webFonts.js";

const font = (id) => WEB_FONTS.find((item) => item.id === id);

test("a stored stack is recognised by its first family, quoted or not", () => {
  assert.equal(webFontOf(fontStackOf(font("noto-sans-tc"))), font("noto-sans-tc"));
  assert.equal(webFontOf("'Bebas Neue', Impact"), font("bebas-neue"));
  assert.equal(webFontOf("montserrat, sans-serif"), font("montserrat"));
  assert.equal(webFontOf('"PingFang TC", "Noto Sans TC", sans-serif'), null, "only the first family counts");
  assert.equal(webFontOf(undefined), null);
  assert.equal(firstFamily('  "LXGW WenKai TC" , serif'), "LXGW WenKai TC");
});

test("every font has a unique id and family and a device fallback", () => {
  assert.equal(new Set(WEB_FONTS.map((item) => item.id)).size, WEB_FONTS.length);
  assert.equal(new Set(WEB_FONTS.map((item) => item.family)).size, WEB_FONTS.length);
  for (const item of WEB_FONTS) {
    assert.ok(item.fallback.length > 0, item.id);
    assert.ok(item.weights.includes(400), item.id);
  }
});

test("Konva font styles map to a weight and a slant", () => {
  assert.deepEqual(faceOf("normal"), { weight: 400, style: "normal" });
  assert.deepEqual(faceOf("bold"), { weight: 700, style: "normal" });
  assert.deepEqual(faceOf("italic"), { weight: 400, style: "italic" });
  assert.deepEqual(faceOf("italic bold"), { weight: 700, style: "italic" });
  assert.deepEqual(faceOf(undefined), { weight: 400, style: "normal" });
});

test("a missing weight falls back to the nearest one the font ships", () => {
  assert.equal(availableWeight(font("huninn"), 700), 400);
  assert.equal(availableWeight(font("noto-sans-tc"), 700), 700);
});

test("requests merge texts per face and skip device fonts, hidden texts and other elements", () => {
  const stack = fontStackOf(font("noto-sans-tc"));
  const requests = fontRequests([
    { type: "text", text: "你好 世界", fontFamily: stack, fontStyle: "normal" },
    { type: "text", text: "好嗎", fontFamily: stack },
    { type: "text", text: "標題", fontFamily: stack, fontStyle: "bold" },
    { type: "text", text: "藏起來", fontFamily: stack, hidden: true },
    { type: "text", text: "裝置", fontFamily: "Arial, sans-serif" },
    { type: "image", fontFamily: stack },
  ]);
  assert.equal(requests.length, 2);
  const regular = requests.find((item) => item.weight === 400);
  assert.equal(regular.key, "noto-sans-tc/400/normal");
  assert.deepEqual([...regular.text].sort(), [..."你好世界嗎"].sort(), "spaces dropped, repeats merged");
  assert.equal(requests.find((item) => item.weight === 700).text.length, 2);
});

test("an empty text still asks for its face", () => {
  const [request] = fontRequests([{ type: "text", text: "  ", fontFamily: fontStackOf(font("caveat")) }]);
  assert.equal(request.text, "A");
  assert.equal(fontQuery(request), 'normal 400 32px "Caveat"');
});
