// Draws the original sticker packs and writes src/stickers/packs/*.js.
// Every sticker is one filled SVG path in a single colour, so it can be
// recoloured and scaled without blurring. Strokes are turned into filled
// outlines here, because a stroked path would distort when the box is
// stretched on one axis. Run after changing a drawing:
//   node scripts/sticker-art.mjs
// Published sticker ids must not be renamed or removed: saved projects refer
// to them.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import opentype from "opentype.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// ---------- geometry ----------

const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
const rotate = (a, angle) => [
  a[0] * Math.cos(angle) - a[1] * Math.sin(angle),
  a[0] * Math.sin(angle) + a[1] * Math.cos(angle),
];

// Deterministic noise, so re-running the script gives the same drawings.
function random(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function area(poly) {
  let total = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    total += x1 * y2 - x2 * y1;
  }
  return total / 2;
}

// Filled shapes are wound one way and holes the other, so overlapping
// pieces merge under the nonzero rule instead of cancelling.
const solid = (poly) => (area(poly) < 0 ? [...poly].reverse() : poly);
const hole = (poly) => (area(poly) > 0 ? [...poly].reverse() : poly);

// Catmull-Rom curve through the points.
function smooth(points, { closed = false, steps = 10 } = {}) {
  const n = points.length;
  const at = (i) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const out = [];
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i += 1) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let j = 0; j < steps; j += 1) {
      const t = j / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push(
        [0, 1].map(
          (k) =>
            0.5 *
            (2 * p1[k] +
              (-p0[k] + p2[k]) * t +
              (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
              (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)
        )
      );
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

function cubic(p0, p1, p2, p3, steps = 40) {
  const out = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    out.push([0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]));
  }
  return out;
}

function ellipse(cx, cy, rx, ry, { steps = 72, start = 0, sweep = TAU, wobble = 0, seed = 1 } = {}) {
  const rand = random(seed);
  const phase = rand() * TAU;
  const out = [];
  const full = Math.abs(sweep - TAU) < 1e-9;
  const count = full ? steps : steps + 1;
  for (let i = 0; i < count; i += 1) {
    const a = start + (sweep * i) / steps;
    const k = 1 + wobble * Math.sin(a * 3 + phase) * 0.5 + wobble * Math.sin(a * 5 + phase * 2) * 0.25;
    out.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return out;
}

// Brush taper: thin start, full body, pointed finish.
const brush = (start = 0.45, end = 0.25) => (t) => {
  const s = Math.min(1, t / 0.2);
  const e = Math.min(1, (1 - t) / 0.28);
  const rise = start + (1 - start) * Math.sin((s * Math.PI) / 2);
  const fall = end + (1 - end) * Math.sin((e * Math.PI) / 2);
  return Math.min(rise, fall);
};
const even = () => 1;

// Open stroke along the points, outlined with round caps.
function stroke(points, width, { taper = brush(), jitter = 0, seed = 1 } = {}) {
  const rand = random(seed);
  const n = points.length;
  const lengths = [0];
  for (let i = 1; i < n; i += 1) lengths.push(lengths[i - 1] + len(sub(points[i], points[i - 1])));
  const total = lengths[n - 1] || 1;
  const left = [];
  const right = [];
  const normals = [];
  const radii = [];
  for (let i = 0; i < n; i += 1) {
    const tangent = unit(sub(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]));
    const normal = [-tangent[1], tangent[0]];
    const r = (width / 2) * taper(lengths[i] / total) * (1 + (rand() - 0.5) * jitter);
    normals.push({ tangent, normal });
    radii.push(r);
    left.push(add(points[i], mul(normal, r)));
    right.push(sub(points[i], mul(normal, r)));
  }
  const cap = (center, { tangent, normal }, r, forward) => {
    const out = [];
    for (let j = 1; j < 8; j += 1) {
      const a = (Math.PI * j) / 8;
      const dir = forward
        ? add(mul(normal, Math.cos(a)), mul(tangent, Math.sin(a)))
        : add(mul(normal, -Math.cos(a)), mul(tangent, -Math.sin(a)));
      out.push(add(center, mul(dir, r)));
    }
    return out;
  };
  return solid([
    ...left,
    ...cap(points[n - 1], normals[n - 1], radii[n - 1], true),
    ...right.reverse(),
    ...cap(points[0], normals[0], radii[0], false),
  ]);
}

// Closed outline drawn as a band: returns [outer, inner hole].
function band(points, width) {
  const n = points.length;
  const outer = [];
  const inner = [];
  const sign = area(points) > 0 ? 1 : -1;
  for (let i = 0; i < n; i += 1) {
    const tangent = unit(sub(points[(i + 1) % n], points[(i - 1 + n) % n]));
    const normal = mul([tangent[1], -tangent[0]], sign);
    outer.push(add(points[i], mul(normal, width / 2)));
    inner.push(sub(points[i], mul(normal, width / 2)));
  }
  return [solid(outer), hole(inner)];
}

// Two quick strokes meeting at the tip, like a hand-drawn arrowhead.
function arrowhead(tip, direction, size, width, seed = 1) {
  const back = mul(unit(direction), -1);
  const a = add(tip, mul(rotate(back, 32 * DEG), size));
  const b = add(tip, mul(rotate(back, -30 * DEG), size * 0.92));
  return [
    stroke(smooth([a, mul(add(a, tip), 0.5), tip], { steps: 6 }), width, { taper: brush(0.5, 0.8), seed }),
    stroke(smooth([tip, mul(add(b, tip), 0.5), b], { steps: 6 }), width, { taper: brush(0.8, 0.45), seed: seed + 1 }),
  ];
}

const endDirection = (points) => sub(points[points.length - 1], points[points.length - 4]);
const startDirection = (points) => sub(points[0], points[3]);

function star(cx, cy, outer, inner, spikes, rotation = -Math.PI / 2, seed = 0, wobble = 0) {
  const rand = random(seed || 7);
  const out = [];
  for (let i = 0; i < spikes * 2; i += 1) {
    const r = i % 2 === 0 ? outer * (1 - wobble * rand()) : inner * (1 - wobble * 0.5 * rand());
    const a = rotation + (Math.PI * i) / spikes;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

function roundRect(x, y, w, h, r, steps = 8) {
  const out = [];
  const corners = [
    [x + w - r, y + r, -Math.PI / 2],
    [x + w - r, y + h - r, 0],
    [x + r, y + h - r, Math.PI / 2],
    [x + r, y + r, Math.PI],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= steps; i += 1) {
      const a = a0 + (Math.PI / 2) * (i / steps);
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return out;
}

// ---------- text (Bebas Neue, SIL OFL 1.1) ----------

const fontFile = path.join(root, "node_modules/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff");
const fontBuffer = await readFile(fontFile);
const font = opentype.parse(fontBuffer.buffer.slice(fontBuffer.byteOffset, fontBuffer.byteOffset + fontBuffer.byteLength));

// Text centred on (cx, cy) with the given cap height, as path commands.
function text(value, cx, cy, capHeight, letterSpacing = 0) {
  const size = capHeight / 0.7;
  const glyphs = font.stringToGlyphs(value);
  const scale = size / font.unitsPerEm;
  const advance = glyphs.reduce((sum, g) => sum + g.advanceWidth * scale, 0) + letterSpacing * (glyphs.length - 1);
  let x = cx - advance / 2;
  const commands = [];
  for (const glyph of glyphs) {
    const p = glyph.getPath(x, 0, size);
    commands.push(...p.commands);
    x += glyph.advanceWidth * scale + letterSpacing;
  }
  // Centre on the real ink bounds.
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of commands) {
    for (const key of ["y", "y1", "y2"]) if (c[key] != null) {
      minY = Math.min(minY, c[key]);
      maxY = Math.max(maxY, c[key]);
    }
  }
  const dy = cy - (minY + maxY) / 2;
  return commands.map((c) => {
    const moved = { ...c };
    for (const key of ["y", "y1", "y2"]) if (moved[key] != null) moved[key] += dy;
    return moved;
  });
}

// ---------- output ----------

const fmt = (v) => {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? "0" : String(r);
};

// A sticker is a list of polygons and optional text commands. The result is
// moved so the drawing starts at (pad, pad) and the viewBox fits it.
function build({ shapes = [], texts = [], pad = 4 }) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x, y) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  shapes.forEach((poly) => poly.forEach(([x, y]) => grow(x, y)));
  texts.forEach((c) => {
    if (c.x != null) grow(c.x, c.y);
  });
  const ox = pad - minX;
  const oy = pad - minY;
  const parts = shapes.map(
    (poly) => `M${poly.map(([x, y]) => `${fmt(x + ox)} ${fmt(y + oy)}`).join(" ")}Z`
  );
  let t = "";
  for (const c of texts) {
    const p = (x, y) => `${fmt(x + ox)} ${fmt(y + oy)}`;
    if (c.type === "M") t += `M${p(c.x, c.y)}`;
    else if (c.type === "L") t += `L${p(c.x, c.y)}`;
    else if (c.type === "Q") t += `Q${p(c.x1, c.y1)} ${p(c.x, c.y)}`;
    else if (c.type === "C") t += `C${p(c.x1, c.y1)} ${p(c.x2, c.y2)} ${p(c.x, c.y)}`;
    else if (c.type === "Z") t += "Z";
  }
  return {
    viewBox: [Math.ceil(maxX - minX + pad * 2), Math.ceil(maxY - minY + pad * 2)],
    d: parts.join("") + t,
  };
}

// ---------- packs ----------

const W = 14; // default brush width

const arrows = {
  id: "arrows",
  name: "箭頭",
  color: "#2b2b2b",
  stickers: {
    straight: ["直箭頭", () => {
      const line = smooth([[0, 40], [60, 34], [130, 30], [190, 22]]);
      return { shapes: [stroke(line, W, { seed: 3 }), ...arrowhead(line.at(-1), endDirection(line), 44, W, 4)] };
    }],
    curve: ["彎箭頭", () => {
      const line = cubic([0, 120], [20, 30], [120, 0], [190, 50]);
      return { shapes: [stroke(line, W, { seed: 5 }), ...arrowhead(line.at(-1), endDirection(line), 44, W, 6)] };
    }],
    loop: ["繞圈箭頭", () => {
      // The loop is split where it crosses itself so each piece outlines cleanly.
      const a = cubic([0, 110], [50, 105], [100, 90], [118, 55], 24);
      const b = cubic([118, 55], [136, 20], [96, 0], [80, 25], 20);
      const c = cubic([80, 25], [62, 52], [110, 105], [210, 70], 30);
      return {
        shapes: [
          stroke(a, W, { taper: brush(0.45, 1), seed: 7 }),
          stroke(b, W, { taper: even, seed: 8 }),
          stroke(c, W, { taper: brush(1, 0.3), seed: 9 }),
          ...arrowhead(c.at(-1), endDirection(c), 42, W, 10),
        ],
      };
    }],
    zigzag: ["折線箭頭", () => {
      const pts = [[0, 100], [55, 40], [95, 90], [150, 25]];
      const shapes = [];
      for (let i = 0; i < pts.length - 1; i += 1) {
        shapes.push(stroke(smooth([pts[i], pts[i + 1]], { steps: 12 }), W, { taper: even, seed: 20 + i }));
      }
      shapes.push(...arrowhead(pts.at(-1), sub(pts.at(-1), pts.at(-2)), 40, W, 25));
      return { shapes };
    }],
    down: ["向下箭頭", () => {
      const line = cubic([30, 0], [-10, 60], [70, 90], [40, 170]);
      return { shapes: [stroke(line, W, { seed: 11 }), ...arrowhead(line.at(-1), endDirection(line), 40, W, 12)] };
    }],
    double: ["雙向箭頭", () => {
      const line = smooth([[0, 30], [70, 22], [140, 22], [210, 30]]);
      return {
        shapes: [
          stroke(line, W, { taper: brush(0.8, 0.8), seed: 13 }),
          ...arrowhead(line.at(-1), endDirection(line), 40, W, 14),
          ...arrowhead(line[0], startDirection(line), 40, W, 16),
        ],
      };
    }],
    cycle: ["循環箭頭", () => {
      const arc = ellipse(90, 90, 80, 76, { start: -60 * DEG, sweep: 290 * DEG, steps: 60, seed: 3, wobble: 0.03 });
      return { shapes: [stroke(arc, W, { seed: 17 }), ...arrowhead(arc.at(-1), endDirection(arc), 40, W, 18)] };
    }],
    block: ["粗箭頭", () => {
      const poly = [[0, 38], [110, 34], [106, 0], [190, 58], [104, 118], [110, 82], [0, 80]];
      return { shapes: [solid(roundPolygon(poly, 8))] };
    }],
    wave: ["波浪箭頭", () => {
      const pts = [];
      // Two and a quarter waves, ending on a crest so the head points right.
      for (let i = 0; i <= 60; i += 1) {
        const x = i * 3.2;
        pts.push([x, 40 - Math.sin((i / 60) * TAU * 2.25) * 22]);
      }
      for (let i = 1; i <= 6; i += 1) pts.push([192 + i * 4, 18 + i * 0.3]);
      return { shapes: [stroke(pts, W, { seed: 19 }), ...arrowhead(pts.at(-1), endDirection(pts), 40, W, 20)] };
    }],
  },
};

// Polygon with rounded corners (radius r), sampled.
function roundPolygon(poly, r, steps = 5) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i += 1) {
    const prev = poly[(i - 1 + n) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    const a = unit(sub(prev, cur));
    const b = unit(sub(next, cur));
    const ra = Math.min(r, len(sub(prev, cur)) / 2);
    const rb = Math.min(r, len(sub(next, cur)) / 2);
    const p0 = add(cur, mul(a, ra));
    const p2 = add(cur, mul(b, rb));
    for (let j = 0; j <= steps; j += 1) {
      const t = j / steps;
      const u = 1 - t;
      out.push([0, 1].map((k) => u * u * p0[k] + 2 * u * t * cur[k] + t * t * p2[k]));
    }
  }
  return out;
}

// Speech bubble silhouette: an ellipse with a tail pulled out at `angle`.
// The tail edges bend slightly, like a drawn bubble.
function bubbleOutline(cx, cy, rx, ry, angle, tip, spread = 15 * DEG) {
  const arc = ellipse(cx, cy, rx, ry, { start: angle + spread, sweep: TAU - spread * 2, steps: 64 });
  const end = arc.at(-1);
  const start = arc[0];
  const bend = (from, to, k) => {
    const mid = mul(add(from, to), 0.5);
    const toward = mul(sub([cx, cy], mid), k);
    return cubic(from, add(mid, toward), add(mid, toward), to, 10).slice(1, -1);
  };
  return [...arc, ...bend(end, tip, 0.12), tip, ...bend(tip, start, 0.12)];
}

function rectBubbleOutline(x, y, w, h, r, tipX, tip, base = [14, 18]) {
  // Rounded rectangle with a tail on the bottom edge at tipX.
  const out = [];
  const corner = (cx, cy, a0) => {
    for (let i = 0; i <= 8; i += 1) {
      const a = a0 + (Math.PI / 2) * (i / 8);
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  };
  corner(x + w - r, y + r, -Math.PI / 2);
  corner(x + w - r, y + h - r, 0);
  out.push([tipX + base[1], y + h], tip, [tipX - base[0], y + h]);
  corner(x + r, y + h - r, Math.PI / 2);
  corner(x + r, y + r, Math.PI);
  return out;
}

const cloudPuffs = (cx, cy, rx, ry, count, puff, seed) => {
  const rand = random(seed);
  const shapes = [ellipse(cx, cy, rx * 0.92, ry * 0.86, { steps: 48 })];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * TAU + rand() * 0.15;
    const r = puff * (0.85 + rand() * 0.35);
    shapes.push(ellipse(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, r, r, { steps: 32 }));
  }
  return shapes.map(solid);
};

const bubbles = {
  id: "bubbles",
  name: "對話框",
  color: "#2b2b2b",
  stickers: {
    round: ["圓形對話框", () => ({
      shapes: [solid(bubbleOutline(100, 70, 96, 66, 2.1, [36, 172]))],
    })],
    "round-outline": ["圓形外框", () => ({
      shapes: [
        solid(bubbleOutline(100, 70, 96, 66, 2.1, [36, 172])),
        hole(bubbleOutline(100, 70, 86, 56, 2.1, [46, 148], 10 * DEG)),
      ],
    })],
    rect: ["方形對話框", () => ({
      shapes: [solid(rectBubbleOutline(0, 0, 200, 120, 22, 150, [178, 164]))],
    })],
    "rect-outline": ["方形外框", () => ({
      shapes: [
        solid(rectBubbleOutline(0, 0, 200, 120, 22, 150, [178, 164])),
        hole(rectBubbleOutline(10, 10, 180, 100, 12, 152, [170, 140], [5, 7])),
      ],
    })],
    thought: ["思考雲", () => ({
      shapes: [
        ...cloudPuffs(100, 66, 82, 48, 11, 26, 4),
        solid(ellipse(42, 140, 13, 11, { steps: 28 })),
        solid(ellipse(20, 166, 8, 7, { steps: 24 })),
      ],
    })],
    shout: ["爆炸框", () => ({
      shapes: [solid(star(110, 90, 108, 70, 13, -Math.PI / 2, 11, 0.22))],
    })],
    "shout-outline": ["爆炸外框", () => ({
      shapes: [
        solid(star(110, 90, 108, 70, 13, -Math.PI / 2, 11, 0.22)),
        hole(star(110, 90, 84, 61, 13, -Math.PI / 2, 11, 0.22)),
      ],
    })],
    typing: ["輸入中", () => {
      const outline = rectBubbleOutline(0, 0, 160, 80, 40, 40, [18, 114], [2, 22]);
      return {
        shapes: [
          solid(outline),
          hole(ellipse(48, 40, 11, 11, { steps: 24 })),
          hole(ellipse(80, 40, 11, 11, { steps: 24 })),
          hole(ellipse(112, 40, 11, 11, { steps: 24 })),
        ],
      };
    }],
  },
};

const marks = {
  id: "marks",
  name: "手繪標記",
  color: "#ffd84d",
  stickers: {
    underline: ["底線", () => ({
      shapes: [stroke(smooth([[0, 18], [70, 10], [150, 12], [230, 4]]), 16, { seed: 31, jitter: 0.15 })],
    })],
    "double-underline": ["雙底線", () => ({
      shapes: [
        stroke(smooth([[0, 14], [80, 8], [160, 10], [230, 4]]), 13, { seed: 32, jitter: 0.15 }),
        stroke(smooth([[16, 40], [90, 34], [170, 36], [222, 30]]), 12, { seed: 33, jitter: 0.15 }),
      ],
    })],
    "wave-underline": ["波浪底線", () => {
      const pts = [];
      for (let i = 0; i <= 80; i += 1) pts.push([i * 3, 16 + Math.sin((i / 80) * TAU * 3.5) * 10]);
      return { shapes: [stroke(pts, 12, { seed: 34, taper: brush(0.6, 0.4) })] };
    }],
    circle: ["圈起來", () => {
      // A loose loop that overshoots its start, drawn in two passes.
      const first = ellipse(120, 60, 116, 54, { start: 200 * DEG, sweep: 210 * DEG, steps: 40, wobble: 0.04, seed: 5 });
      const second = ellipse(122, 62, 110, 52, { start: 400 * DEG, sweep: 190 * DEG, steps: 38, wobble: 0.05, seed: 6 });
      return {
        shapes: [
          stroke(first, 11, { taper: brush(0.4, 1), seed: 35 }),
          stroke(second, 11, { taper: brush(1, 0.2), seed: 36 }),
        ],
      };
    }],
    highlight: ["螢光筆", () => {
      const rand = random(37);
      const top = [];
      const bottom = [];
      for (let i = 0; i <= 24; i += 1) {
        const x = i * 10;
        top.push([x, 4 + (rand() - 0.5) * 4 - i * 0.12]);
        bottom.push([x, 46 + (rand() - 0.5) * 4 - i * 0.12]);
      }
      const leftEnd = [[-4, 34], [-2, 16]];
      const rightEnd = [[244, 12], [246, 34]];
      return { shapes: [solid([...top, ...rightEnd, ...bottom.reverse(), ...leftEnd])] };
    }],
    check: ["打勾", () => ({
      shapes: [
        stroke(smooth([[0, 70], [22, 88], [44, 110]], { steps: 8 }), 18, { taper: brush(0.5, 1), seed: 38 }),
        stroke(smooth([[44, 110], [90, 50], [150, 0]], { steps: 12 }), 18, { taper: brush(1, 0.3), seed: 39 }),
      ],
    })],
    cross: ["打叉", () => ({
      shapes: [
        stroke(smooth([[0, 4], [60, 64], [120, 122]]), 18, { seed: 40 }),
        stroke(smooth([[118, 0], [62, 58], [4, 120]]), 18, { seed: 41 }),
      ],
    })],
    emphasis: ["強調線", () => ({
      shapes: [
        stroke(smooth([[30, 10], [44, 42], [56, 70]], { steps: 6 }), 12, { seed: 42 }),
        stroke(smooth([[0, 70], [30, 82], [56, 94]], { steps: 6 }), 12, { seed: 43 }),
        stroke(smooth([[78, 0], [80, 34], [82, 64]], { steps: 6 }), 12, { seed: 44 }),
      ],
    })],
    "star-doodle": ["手繪星星", () => {
      const pts = star(80, 80, 78, 34, 5, -Math.PI / 2, 9, 0.08);
      const shapes = [];
      for (let i = 0; i < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        shapes.push(stroke(smooth([a, b], { steps: 10 }), 10, { taper: even, seed: 50 + i }));
      }
      return { shapes };
    }],
    "heart-doodle": ["手繪愛心", () => ({
      shapes: [
        stroke(cubic([80, 150], [10, 100], [-10, 30], [40, 14]), 11, { taper: brush(1, 1), seed: 60 }),
        stroke(cubic([40, 14], [64, 6], [78, 24], [80, 40]), 11, { taper: even, seed: 61 }),
        stroke(cubic([80, 40], [84, 22], [100, 4], [126, 14]), 11, { taper: even, seed: 62 }),
        stroke(cubic([126, 14], [172, 34], [150, 104], [82, 152]), 11, { taper: brush(1, 0.5), seed: 63 }),
      ],
    })],
    sparkle: ["閃亮", () => {
      // Four-point sparkle with curved, pinched sides.
      const out = [];
      const c = [70, 70];
      for (let i = 0; i < 4; i += 1) {
        const a = (i * Math.PI) / 2 - Math.PI / 2;
        const tip = add(c, [Math.cos(a) * 68, Math.sin(a) * 68]);
        const nextTip = add(c, [Math.cos(a + Math.PI / 2) * 68, Math.sin(a + Math.PI / 2) * 68]);
        out.push(...cubic(tip, add(c, mul(sub(tip, c), 0.18)), add(c, mul(sub(nextTip, c), 0.18)), nextTip, 14).slice(0, -1));
      }
      return { shapes: [solid(out), solid(star(140, 18, 16, 6, 4, -Math.PI / 2))] };
    }],
  },
};

function rosette(cx, cy, r, bumps, depth) {
  const out = [];
  const steps = bumps * 8;
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * TAU;
    const k = r - depth * (0.5 - 0.5 * Math.cos(a * bumps));
    out.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k]);
  }
  return out;
}

const labels = {
  id: "labels",
  name: "標籤印章",
  color: "#ff6b57",
  stickers: {
    tag: ["吊牌", () => {
      const body = roundPolygon([[44, 0], [200, 0], [200, 100], [44, 100], [0, 50]], 12);
      return { shapes: [solid(body), hole(ellipse(36, 50, 10, 10, { steps: 24 }))] };
    }],
    ribbon: ["緞帶橫幅", () => {
      // The ends sit lower and behind the band; a notch cut into each end.
      const main = roundPolygon([[36, 0], [204, 0], [204, 58], [36, 58]], 4);
      const leftTail = [[0, 24], [52, 24], [52, 84], [0, 84], [18, 54]];
      const rightTail = [[188, 24], [240, 24], [222, 54], [240, 84], [188, 84]];
      return {
        shapes: [solid(main), solid(leftTail), solid(rightTail)],
      };
    }],
    pill: ["膠囊標籤", () => ({ shapes: [solid(roundRect(0, 0, 200, 64, 32))] })],
    flag: ["三角旗", () => ({
      shapes: [
        solid(roundPolygon([[0, 0], [170, 34], [0, 68]], 6)),
        solid(roundRect(-12, -10, 10, 150, 5)),
      ],
    })],
    rosette: ["鋸齒徽章", () => ({ shapes: [solid(rosette(90, 90, 90, 16, 10))] })],
    "stamp-ring": ["印章圈", () => ({
      shapes: [
        solid(ellipse(90, 90, 88, 88, { steps: 96 })),
        hole(ellipse(90, 90, 78, 78, { steps: 96 })),
        solid(ellipse(90, 90, 72, 72, { steps: 96 })),
        hole(ellipse(90, 90, 68, 68, { steps: 96 })),
      ],
    })],
    new: ["NEW 標籤", () => ({
      shapes: [roundRect(0, 0, 180, 76, 38)],
      texts: text("NEW", 90, 38, 40, 4),
      fillRule: "evenodd",
    })],
    sale: ["SALE 徽章", () => ({
      shapes: [rosette(90, 90, 90, 16, 10)],
      texts: text("SALE", 90, 90, 46, 3),
      fillRule: "evenodd",
    })],
    hot: ["HOT 爆炸貼", () => ({
      shapes: [star(100, 90, 100, 74, 14, -Math.PI / 2, 21, 0.12)],
      texts: text("HOT", 100, 90, 50, 3),
      fillRule: "evenodd",
    })],
    best: ["BEST 印章", () => ({
      shapes: [ellipse(90, 90, 88, 88, { steps: 96 }), ellipse(90, 90, 76, 76, { steps: 96 })],
      texts: text("BEST", 90, 90, 44, 3),
      fillRule: "evenodd",
    })],
  },
};

const PACKS = [arrows, bubbles, marks, labels];

for (const pack of PACKS) {
  const stickers = Object.entries(pack.stickers).map(([id, [name, draw]]) => {
    const drawing = draw();
    const { viewBox, d } = build(drawing);
    return {
      id,
      name,
      viewBox,
      d,
      ...(drawing.fillRule ? { fillRule: drawing.fillRule } : {}),
      color: pack.color,
    };
  });
  const body = `// 貼圖包「${pack.name}」：原創向量貼圖，單色、可換色。格式說明見 src/stickers/README.md。
// 這個檔案由 scripts/sticker-art.mjs 產生，請改那支腳本再執行 npm run stickers:art。
export default ${JSON.stringify({ id: pack.id, name: pack.name, stickers }, null, 2)};
`;
  await writeFile(path.join(root, "src/stickers/packs", `${pack.id}.js`), body);
  console.log(`${pack.id}: ${stickers.length} stickers, ${(body.length / 1024).toFixed(1)}KB`);
}
