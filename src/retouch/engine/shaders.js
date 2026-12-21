// GLSL for the retouch pipeline. COLOR_FRAGMENT mirrors colorMath.js line for
// line; the constants are injected from there so the two cannot drift apart.
import { FADE_DIM, FADE_LIFT, SHARPEN_GAIN, TINT_GAIN, TONE_GAIN, VIGNETTE_GAIN, VIGNETTE_INNER } from "./colorMath.js";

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
export const GEOMETRY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform mat3 uUvMatrix;
out vec4 outColor;
void main() {
  vec2 uv = (uUvMatrix * vec3(vUv, 1.0)).xy;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
    outColor = vec4(0.0);
    return;
  }
  outColor = texture(uTex, uv);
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
