// GLSL for the retouch pipeline. COLOR_FRAGMENT mirrors colorMath.js line for
// line; the constants are injected from there so the two cannot drift apart.
import { FADE_DIM, FADE_LIFT, SHARPEN_GAIN, TINT_GAIN, TONE_GAIN, VIGNETTE_GAIN, VIGNETTE_INNER } from "./colorMath.js";

import { MAX_WARP_OPS, PERSON_FULL, PERSON_NONE, SQUEEZE_FLAT, SQUEEZE_REACH } from "../face/geometry.js";
import { HEAL_RING, MAX_HEAL_SPOTS } from "../heal.js";

const f = (value) => (Number.isInteger(value) ? `${value}.0` : String(value));

// One triangle that covers the viewport; vUv runs 0..1 with v = 0 at the
// bottom of the render target.
export const FULLSCREEN_VERTEX = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// Geometry: where each output pixel comes from in the source photo. Textures
// are uploaded unflipped, so texture row 0 is the top of the photo, and the
// intermediate target keeps that convention (its row 0 is the top too).
// Face warp, shared by the geometry and skin stages. Mirrors warpPoint() and
// warpPointKeepingBackground() in face/geometry.js: positions are in photo
// units (x 0..aspect, y 0..1).
const WARP_GLSL = `
uniform vec4 uOpA[${MAX_WARP_OPS}];
uniform vec4 uOpB[${MAX_WARP_OPS}];
uniform int uOpCount;
uniform float uAspect;
uniform sampler2D uPerson;
uniform bool uHasPerson;
uniform bool uMirrorFill; // small head: fill the uncovered strip by mirroring

// What the "free" operations add: they move person and background alike.
vec2 warpFree;

// Operation kinds (a.w): 0 push, 1 scale, 2 squeeze towards a line, 3 stretch
// of whole rows. Stretches come first in the list and move the position the
// others are evaluated at; base is that position. b.w is the "free" flag of
// a push or scale, and the fade of a squeeze (which is never free).
vec2 warpAll(vec2 uv, out vec2 base) {
  vec2 p = vec2(uv.x * uAspect, uv.y);
  vec2 q = p;
  vec2 fr = vec2(0.0);
  for (int i = 0; i < ${MAX_WARP_OPS}; i++) {
    if (i >= uOpCount) break;
    vec4 a = uOpA[i];
    vec4 b = uOpB[i];
    if (a.w > 2.5) {
      float top = a.x - b.x;
      float from = a.y - b.x;
      float to = a.z + b.y;
      if (p.y <= 0.0 || p.y >= 1.0) p.y = p.y;
      else if (p.y < top) p.y = p.y * a.x / top;
      else if (p.y < from) p.y = p.y + b.x;
      else if (p.y < to) p.y = a.y + (p.y - from) * (a.z - a.y) / (to - from);
      else p.y = a.z + (p.y - to) * (1.0 - a.z) / max(1.0 - to, 1e-6);
      q = p;
      continue;
    }
    vec2 d = p - a.xy;
    float r2 = a.z * a.z;
    if (a.w > 1.5) {
      vec2 e = b.xy - a.xy;
      float len2 = dot(e, e);
      float t = dot(d, e) / (len2 > 0.0 ? len2 : 1.0);
      vec2 n = d - e * t;
      float s = sqrt(dot(n, n) / r2);
      if (s < ${f(SQUEEZE_REACH)}) {
        float w = s <= 1.0 ? 1.0 : (1.0 - smoothstep(${f(SQUEEZE_FLAT)}, ${f(SQUEEZE_REACH)}, s)) / s;
        w *= smoothstep(-b.w, b.w, t) * smoothstep(-b.w, b.w, 1.0 - t);
        q += n * (b.z * w);
      }
      continue;
    }
    float d2 = dot(d, d);
    if (d2 < r2) {
      float w = 1.0 - d2 / r2;
      w *= w;
      vec2 m = a.w < 0.5 ? -b.xy * w : d * (b.z * w);
      if (b.w > 0.5) fr += m;
      else q += m;
    }
  }
  base = vec2(p.x / uAspect, p.y);
  warpFree = vec2(fr.x / uAspect, fr.y);
  return vec2(q.x / uAspect, q.y);
}

float personAt(vec2 uv) {
  return smoothstep(${f(PERSON_NONE)}, ${f(PERSON_FULL)}, texture(uPerson, uv).r);
}

vec2 warp(vec2 uv) {
  vec2 base;
  vec2 moved = warpAll(uv, base);
  vec2 result = moved;
  if (uHasPerson) {
    float here = personAt(base);
    float there = personAt(moved);
    // Where the person used to be and no longer is, there is nothing behind
    // them to show. That strip is filled with the background just outside the
    // old outline, mirrored across it, so it joins the untouched background
    // without a step. The outline is found by halving along the move.
    vec2 fill = base;
    if (uMirrorFill && here > there + 0.02) {
      float lo = 0.0;
      float hi = 1.0;
      for (int i = 0; i < 5; i++) {
        float mid = 0.5 * (lo + hi);
        if (personAt(mix(base, moved, mid)) > 0.5) lo = mid; else hi = mid;
      }
      fill = mix(base, moved, min(1.0, 2.0 * hi));
    }
    result = uMirrorFill ? mix(mix(base, fill, here), moved, there) : mix(base, moved, max(here, there));
  }
  result += warpFree;
  // A move near the photo's edge would read past it and leave a hole. A pixel
  // that started inside the photo stays inside: the edge is stretched instead.
  if (uv == clamp(uv, 0.0, 1.0)) result = clamp(result, 0.0, 1.0);
  return result;
}`;

export const GEOMETRY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform mat3 uUvMatrix;
${WARP_GLSL}
// Manual repair (heal.js): xy = centre in photo units, z = radius.
uniform vec4 uSpots[${MAX_HEAL_SPOTS}];
uniform int uSpotCount;
out vec4 outColor;

// A spot is filled from twelve points on a ring just outside it. Points
// nearer the pixel count for more, so light and shade run on across the fill
// instead of becoming one flat colour.
vec3 heal(vec2 uv, vec3 color) {
  vec2 p = vec2(uv.x * uAspect, uv.y);
  for (int i = 0; i < ${MAX_HEAL_SPOTS}; i++) {
    if (i >= uSpotCount) break;
    vec4 spot = uSpots[i];
    float d = distance(p, spot.xy);
    if (d >= spot.z) continue;
    vec3 sum = vec3(0.0);
    float total = 0.0;
    float soft = spot.z * 0.2;
    for (int k = 0; k < 12; k++) {
      float angle = float(k) * 0.52359878;
      vec2 at = spot.xy + vec2(cos(angle), sin(angle)) * spot.z * ${f(HEAL_RING)};
      vec2 away = p - at;
      float w = 1.0 / (dot(away, away) + soft * soft);
      sum += texture(uTex, clamp(vec2(at.x / uAspect, at.y), 0.0, 1.0)).rgb * w;
      total += w;
    }
    color = mix(color, sum / total, 1.0 - smoothstep(0.62, 1.0, d / spot.z));
  }
  return color;
}

void main() {
  vec2 uv = (uUvMatrix * vec3(vUv, 1.0)).xy;
  if (uOpCount > 0) uv = warp(uv);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
    outColor = vec4(0.0);
    return;
  }
  outColor = texture(uTex, uv);
  if (uSpotCount > 0) outColor.rgb = heal(uv, outColor.rgb);
}`;

export const COLOR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform ivec2 uSize;
uniform float uFlipY;
uniform float uHasLook;
uniform vec4 uLookBasic;
uniform float uFade;
uniform vec3 uTintShadows;
uniform vec3 uTintHighlights;
uniform vec4 uBasic;
uniform float uHighlights;
uniform float uShadows;
uniform float uSharpen;
uniform float uSharpenRadius;
uniform float uVignette;
out vec4 outColor;

vec3 round8(vec3 v) { return floor(clamp(v, 0.0, 255.0) + 0.5); }
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 applyBasic(vec3 rgb, vec4 basic) {
  float offset = basic.x * 0.9;
  float c = basic.y * 1.2;
  float factor = (259.0 * (c + 255.0)) / (255.0 * (259.0 - c));
  vec3 v = round8(factor * (rgb + offset - 128.0) + 128.0);
  float sat = 1.0 + basic.z / 100.0;
  float warm = basic.w * 0.35;
  float grey = luma(v);
  v = grey + (v - grey) * sat + vec3(warm, 0.0, -warm);
  return round8(v);
}

vec3 applyFilterLook(vec3 rgb) {
  float l = luma(rgb) / 255.0;
  float ws = (1.0 - l) * (1.0 - l);
  float wh = l * l;
  vec3 n = rgb / 255.0;
  vec3 v = rgb + uFade * (${f(FADE_LIFT)} * (1.0 - n) * (1.0 - n) - ${f(FADE_DIM)} * n * n);
  return v + ${f(TINT_GAIN)} * (uTintShadows * ws + uTintHighlights * wh);
}

vec3 applyTone(vec3 rgb) {
  float l = luma(rgb) / 255.0;
  float ws = (1.0 - l) * (1.0 - l) * smoothstep(0.0, 0.12, l);
  float wh = l * l * (1.0 - smoothstep(0.88, 1.0, l));
  float delta = ${f(TONE_GAIN)} * ((uShadows / 100.0) * ws + (uHighlights / 100.0) * wh);
  return rgb + delta;
}

void main() {
  vec2 uv = vec2(vUv.x, mix(vUv.y, 1.0 - vUv.y, uFlipY));
  // The centre tap is fetched, not filtered, so untouched pixels stay exact.
  ivec2 px = ivec2(gl_FragCoord.xy);
  if (uFlipY > 0.5) px.y = uSize.y - 1 - px.y;
  vec4 src = texelFetch(uTex, px, 0);
  vec3 c = src.rgb * 255.0;

  if (uSharpen != 0.0) {
    vec2 d = uTexel * uSharpenRadius;
    vec3 sum = texture(uTex, uv + vec2(d.x, 0.0)).rgb + texture(uTex, uv - vec2(d.x, 0.0)).rgb
             + texture(uTex, uv + vec2(0.0, d.y)).rgb + texture(uTex, uv - vec2(0.0, d.y)).rgb;
    float k = (uSharpen / 100.0) * ${f(SHARPEN_GAIN)};
    c = c + k * (4.0 * c - sum * 255.0);
  }

  if (uHasLook > 0.5) {
    c = applyBasic(c, uLookBasic);
    c = applyFilterLook(c);
  }
  c = applyBasic(c, uBasic);
  c = applyTone(c);

  // Position in the photo, top-left origin, for the vignette.
  vec2 p = (uv - 0.5) * 2.0;
  float dist = length(p) / 1.41421356237;
  float vig = 1.0 - (uVignette / 100.0) * ${f(VIGNETTE_GAIN)} * smoothstep(${f(VIGNETTE_INNER)}, 1.0, dist);
  outColor = vec4(round8(c * vig) / 255.0, src.a);
}`;

// Skin: spot removal, smoothing, whitening and eye brightening, on the working
// target.
//   uMask  red = skin, green = eyes, in the photo's own (unwarped) space
// Smoothing is a bilateral filter: it averages neighbours of a similar colour,
// so blotches even out while edges, hair and stubble stay sharp. At most
// SMOOTH_MIX of the result replaces the pixel, which keeps pores visible.
// Spot removal looks at a ring of skin around the pixel. A pixel that is
// darker or redder than its ring, on an even patch of skin, is a spot and is
// replaced by the ring's colour. An uneven ring means an edge (nostril, beard,
// hairline), and nothing is done there.
export const SMOOTH_MIX = 0.82;
export const WHITEN_MIX = 0.3;
export const EYE_GAIN = 26;
// The newer sliders at 100. All small: the face must stay the same person.
export const WRINKLE_MIX = 0.65; // how much of a line fades
export const EYE_BAG_MIX = 0.7; // how much of the bulge is evened out
export const BROW_DARKEN = 0.3; // brow hairs lose this much of their brightness
export const LASH_DARKEN = 0.4;
export const EYELINER_MIX = 0.6;
export const EYE_SHADOW_MIX = 0.38;
export const CONTOUR_SHADE = 0.14;
export const CONTOUR_LIGHT = 0.1;

export const SKIN_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform sampler2D uMask;
uniform sampler2D uMakeup;
uniform mat3 uUvMatrix;
uniform vec2 uTexel;
uniform float uDarkCircle;
uniform float uTeeth;
uniform float uLip;
uniform vec3 uLipColor;
uniform float uBlush;
uniform float uBlurRadius;
uniform float uRadius;
uniform float uSmooth;
uniform float uBlemish;
uniform float uWhiten;
uniform float uTone;
uniform vec3 uToneGain;
uniform int uBgMode; // 0 keep, 1 a flat colour, 2 see-through
uniform vec3 uBgColor;
uniform float uEye;
uniform vec3 uSkinTone;
uniform sampler2D uDetail;
uniform sampler2D uShade;
uniform bool uHasFine;
uniform vec4 uFaceRegion;
uniform float uWrinkle;
uniform float uEyeBag;
uniform float uBrow;
uniform float uEyeliner;
uniform float uEyeShadow;
uniform vec3 uEyeShadowColor;
uniform float uLash;
uniform float uContour;
${WARP_GLSL}
out vec4 outColor;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec2 chroma(vec3 c) {
  float y = luma(c);
  return vec2(c.b - y, c.r - y) * vec2(0.564, 0.713);
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 src = texelFetch(uTex, px, 0);
  vec3 c = src.rgb * 255.0;

  vec2 photoUv = (uUvMatrix * vec3(vUv, 1.0)).xy;
  if (uOpCount > 0) photoUv = warp(photoUv);
  vec3 mask = texture(uMask, photoUv).rgb;
  vec3 makeup = texture(uMakeup, photoUv).rgb;
  if (photoUv.x < 0.0 || photoUv.y < 0.0 || photoUv.x > 1.0 || photoUv.y > 1.0) {
    mask = vec3(0.0);
    makeup = vec3(0.0);
  }
  // The fine masks cover the faces' part of the photo only (face/mask.js).
  //   detail  red = brows, green = lash line, blue = lashes
  //   shade   red = wrinkle zones, green = eye bags, blue = eye shadow,
  //           alpha = contour (below a half shades, above it lights)
  vec2 fineUv = (photoUv - uFaceRegion.xy) * uFaceRegion.zw;
  vec3 detail = vec3(0.0);
  vec4 shade = vec4(0.0, 0.0, 0.0, 128.0 / 255.0);
  if (uHasFine && fineUv.x > 0.0 && fineUv.y > 0.0 && fineUv.x < 1.0 && fineUv.y < 1.0) {
    detail = texture(uDetail, fineUv).rgb;
    shade = texture(uShade, fineUv);
  }

  // Background blur: a disc of samples around the pixel, counting only those
  // that are background themselves so the person does not smear outwards.
  // Wide discs read from smaller copies of the picture (mip levels), which
  // keeps the blur smooth with a fixed number of samples.
  if (uBlurRadius > 0.0 && uHasPerson) {
    float back = 1.0 - smoothstep(0.3, 0.62, texture(uPerson, photoUv).g);
    if (back > 0.003) {
      mat2 toPhoto = mat2(uUvMatrix);
      float lod = max(0.0, log2(uBlurRadius * 0.32));
      vec3 sum = vec3(0.0);
      float total = 0.0;
      for (int i = 0; i < 40; i++) {
        float t = (float(i) + 0.5) / 40.0;
        float angle = float(i) * 2.39996323;
        vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(t) * uBlurRadius * uTexel;
        float w = 1.0 - smoothstep(0.3, 0.62, texture(uPerson, photoUv + toPhoto * offset).g);
        sum += textureLod(uTex, vUv + offset, lod).rgb * 255.0 * w;
        total += w;
      }
      if (total > 0.5) c = mix(c, sum / total, back);
    }
  }

  // Only pixels that look like this face's skin: close in hue, not much darker.
  float toneY = max(luma(uSkinTone), 1.0);
  float hue = 1.0 - smoothstep(14.0, 34.0, distance(chroma(c), chroma(uSkinTone)));
  float light = smoothstep(0.32, 0.55, luma(c) / toneY);
  float skin = mask.r * hue * light;

  float spotSkin = mask.r * smoothstep(0.25, 0.45, luma(c) / toneY);
  if (spotSkin > 0.003 && uBlemish > 0.0) {
    vec3 ring = vec3(0.0);
    float ringY = 0.0;
    float ringY2 = 0.0;
    for (int i = 0; i < 16; i++) {
      float angle = float(i) * 0.39269908;
      float reach = (i % 2 == 0) ? 1.0 : 0.72;
      vec2 offset = vec2(cos(angle), sin(angle)) * reach * uRadius * uTexel;
      vec3 tap = texture(uTex, vUv + offset).rgb * 255.0;
      float y = luma(tap);
      ring += tap;
      ringY += y;
      ringY2 += y * y;
    }
    ring /= 16.0;
    ringY /= 16.0;
    float spread = sqrt(max(ringY2 / 16.0 - ringY * ringY, 0.0));
    float even = 1.0 - smoothstep(9.0, 20.0, spread);
    float ringSkin = 1.0 - smoothstep(16.0, 36.0, distance(chroma(ring), chroma(uSkinTone)));
    float darker = ringY - luma(c);
    float redder = (c.r - c.g) - (ring.r - ring.g);
    float amount = uBlemish / 100.0;
    // A stronger setting also catches fainter marks.
    float low = mix(14.0, 4.0, amount);
    float spot = smoothstep(low, low + 9.0, darker + 0.7 * redder);
    c = mix(c, ring, spot * even * ringSkin * spotSkin * min(1.0, amount * 1.6));
  }

  // Wrinkles: a thin line that is darker than the skin on both sides of it is
  // lifted towards those sides. A shadow's edge has a darker side, so it is
  // left alone, and so is anything as dark as a hair. The line only fades:
  // at most WRINKLE_MIX of it goes.
  float wrinkleZone = shade.r * smoothstep(0.35, 0.55, luma(c) / toneY);
  if (wrinkleZone > 0.003 && uWrinkle > 0.0) {
    float y = luma(c);
    vec3 fill = vec3(0.0);
    float total = 0.0;
    float valley = 0.0;
    for (int i = 0; i < 12; i++) {
      float angle = float(i % 6) * 0.52359878 + (i < 6 ? 0.0 : 0.26179939);
      vec2 offset = vec2(cos(angle), sin(angle)) * (i < 6 ? 0.3 : 0.75) * uRadius * uTexel;
      vec3 a = texture(uTex, vUv + offset).rgb * 255.0;
      vec3 b = texture(uTex, vUv - offset).rgb * 255.0;
      // How much brighter both sides are, and how alike they are.
      float rise = max(0.0, min(luma(a), luma(b)) - y) * (1.0 - smoothstep(10.0, 26.0, abs(luma(a) - luma(b))));
      fill += 0.5 * (a + b) * rise * rise;
      total += rise * rise;
      valley = max(valley, rise);
    }
    if (total > 0.0) {
      fill /= total;
      float line = smoothstep(2.0, 9.0, valley) * (1.0 - smoothstep(34.0, 58.0, valley));
      float fillSkin = 1.0 - smoothstep(16.0, 36.0, distance(chroma(fill), chroma(uSkinTone)));
      c = mix(c, fill, line * fillSkin * wrinkleZone * (uWrinkle / 100.0) * ${f(WRINKLE_MIX)});
    }
  }

  if (skin > 0.003 && uSmooth > 0.0) {
    vec3 sum = c;
    float total = 1.0;
    for (int i = 0; i < 24; i++) {
      float t = (float(i) + 0.5) / 24.0;
      float angle = float(i) * 2.39996323;
      vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(t) * uRadius * uTexel;
      vec3 tap = texture(uTex, vUv + offset).rgb * 255.0;
      vec3 diff = tap - c;
      float w = exp(-dot(diff, diff) / 1800.0);
      sum += tap * w;
      total += w;
    }
    c = mix(c, sum / total, skin * (uSmooth / 100.0) * ${f(SMOOTH_MIX)});
  }

  if (uWhiten > 0.0) {
    vec3 screen = 255.0 - (255.0 - c) * (255.0 - c) / 255.0;
    c = mix(c, screen, skin * (uWhiten / 100.0) * ${f(WHITEN_MIX)});
  }

  // Skin tone: tint the skin, keeping its light and shadow.
  if (uTone > 0.0) {
    c = mix(c, min(c * uToneGain, 255.0), skin * (uTone / 100.0));
  }

  // Eye bags: the bulge under the eye shows as a lighter band over a darker
  // one. That rise and fall is evened out towards the average of the area,
  // and the fine texture on top of it stays.
  if (shade.g > 0.003 && uEyeBag > 0.0) {
    mat2 toFine = mat2(uUvMatrix);
    toFine[0] *= uFaceRegion.zw;
    toFine[1] *= uFaceRegion.zw;
    vec3 near = c;
    vec3 wide = c;
    float wideTotal = 1.0;
    for (int i = 0; i < 8; i++) {
      float angle = float(i) * 0.78539816;
      near += texture(uTex, vUv + vec2(cos(angle), sin(angle)) * 0.5 * uRadius * uTexel).rgb * 255.0;
    }
    near /= 9.0;
    for (int i = 0; i < 20; i++) {
      float t = (float(i) + 0.5) / 20.0;
      float angle = float(i) * 2.39996323;
      vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(t) * 2.4 * uRadius * uTexel;
      vec3 tap = texture(uTex, vUv + offset).rgb * 255.0;
      // Only taps that are under the eye too, and not lashes or shadow.
      float w = texture(uShade, fineUv + toFine * offset).g * (1.0 - smoothstep(30.0, 60.0, abs(luma(tap) - luma(c))));
      wide += tap * w;
      wideTotal += w;
    }
    wide /= wideTotal;
    c += (wide - near) * shade.g * (uEyeBag / 100.0) * ${f(EYE_BAG_MIX)};
  }

  // Dark circles: lift only what is darker than the face's own skin, warmly,
  // so the blue-grey cast goes with it.
  if (uDarkCircle > 0.0) {
    float need = 1.0 - smoothstep(0.62, 1.0, luma(c) / toneY);
    c += mask.b * (uDarkCircle / 100.0) * need * vec3(30.0, 25.0, 19.0);
  }

  // Teeth: inside the mouth, whatever is light and not strongly coloured.
  if (uTeeth > 0.0) {
    float hi = max(c.r, max(c.g, c.b));
    float lo = min(c.r, min(c.g, c.b));
    float pale = 1.0 - smoothstep(0.3, 0.52, (hi - lo) / max(hi, 1.0));
    float tooth = makeup.r * smoothstep(60.0, 120.0, luma(c)) * pale;
    vec3 white = mix(c, vec3(luma(c)), 0.65) + 16.0;
    c = mix(c, white, tooth * (uTeeth / 100.0));
  }

  // Lipstick: the shade's colour at the lip's own brightness, so creases and
  // highlights stay.
  if (uLip > 0.0) {
    float y = luma(c);
    // Never much brighter than the shade itself, or a deep red turns neon.
    vec3 shade = uLipColor * clamp(y / max(luma(uLipColor), 1.0), 0.45, 1.12);
    c = mix(c, shade, makeup.g * (uLip / 100.0) * 0.62);
  }

  // Blush: a soft pink wash, on skin only.
  if (uBlush > 0.0) {
    vec3 pink = c * vec3(1.03, 0.86, 0.88) + vec3(8.0, 0.0, 3.0);
    c = mix(c, pink, makeup.b * mask.r * hue * (uBlush / 100.0) * 0.55);
  }

  // Contour: a little shade on the outer cheeks and jaw, a little light down
  // the nose and on the forehead.
  if (uContour > 0.0) {
    float tilt = (shade.a * 255.0 - 128.0) / 127.0;
    float amount = mask.r * (uContour / 100.0);
    c *= 1.0 - max(-tilt, 0.0) * amount * ${f(CONTOUR_SHADE)} * vec3(0.9, 1.0, 1.08);
    c += (255.0 - c) * max(tilt, 0.0) * amount * ${f(CONTOUR_LIGHT)};
  }

  // Eye shadow: the shade's colour, no brighter than the shade itself, so a
  // deep one also darkens the lid a little. Lashes and brow hairs, being
  // dark, are left out.
  if (uEyeShadow > 0.0) {
    float y = luma(c);
    vec3 lidShade = uEyeShadowColor * clamp(y / max(luma(uEyeShadowColor), 1.0), 0.35, 1.0);
    c = mix(c, lidShade, shade.b * smoothstep(0.3, 0.5, y / toneY) * (uEyeShadow / 100.0) * ${f(EYE_SHADOW_MIX)});
  }

  // Brows and lashes: what is already dark there (the hairs) gets darker.
  // Bare skin between them is not painted.
  if (uBrow > 0.0) {
    float hair = 1.0 - smoothstep(0.45, 0.8, luma(c) / toneY);
    c *= 1.0 - detail.r * hair * (uBrow / 100.0) * ${f(BROW_DARKEN)};
  }
  if (uLash > 0.0) {
    float hair = 1.0 - smoothstep(0.3, 0.65, luma(c) / toneY);
    c *= 1.0 - detail.b * hair * (uLash / 100.0) * ${f(LASH_DARKEN)};
  }

  // Eyeliner: a soft dark line along the upper lash line.
  if (uEyeliner > 0.0) {
    c = mix(c, c * vec3(0.3, 0.27, 0.27), detail.g * (uEyeliner / 100.0) * ${f(EYELINER_MIX)});
  }

  if (uEye > 0.0) {
    float lift = smoothstep(40.0, 190.0, luma(c));
    c += mask.g * (uEye / 100.0) * ${f(EYE_GAIN)} * lift;
  }

  float alpha = src.a;
  if (uBgMode > 0 && uHasPerson) {
    float person = smoothstep(0.3, 0.62, texture(uPerson, photoUv).g);
    if (uBgMode == 1) c = mix(uBgColor, c, person);
    else alpha *= person;
  }

  outColor = vec4(clamp(c, 0.0, 255.0) / 255.0, alpha);
}`;
