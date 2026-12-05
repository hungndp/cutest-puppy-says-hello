// Cutest Puppy — entry program.
//
// Draws one picture of a golden puppy called Pip, code-drawn from scratch,
// and writes it to the grader's output directory as entry.png.
//
// The moment: Pip sits on a round terracotta rug, head tilted toward you,
// big brown eyes straight at the viewer, one paw raised mid-wave because a
// tiny blue butterfly has just fluttered past it. A red bow sits on top of
// his head, a daisy or two dots the rug, and warm morning light falls from
// the top-left corner. One clear moment, readable at a glance.
//
// Node stdlib only (no canvas, no Pillow, no network, no fonts on disk):
// a small software rasterizer draws the scene at 2x and downsamples for
// smooth edges, then a hand-rolled PNG encoder writes deterministic bytes.
// Safe on a read-only filesystem and under uid 65534: the output directory
// itself is never deleted, only its contents are cleared, and only after
// the picture has rendered fully in memory.
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

// ------------------------------------------------------------------ setup

const SIZE = 1024; // final image is SIZE x SIZE
const SUPER = 2; // rasterize at 2x, then average down
const BIG = SIZE * SUPER;
const pxbuf = new Uint8ClampedArray(BIG * BIG * 4); // RGBA, straight alpha

type RGBA = [number, number, number, number]; // 0-255 channels, a = opacity

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

// Blend one source pixel over the destination pixel at (x, y) in BIG space.
function put(x: number, y: number, c: RGBA): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= BIG || iy >= BIG) return;
  const o = (iy * BIG + ix) * 4;
  const a = c[3] / 255;
  if (a >= 1) {
    pxbuf[o] = c[0];
    pxbuf[o + 1] = c[1];
    pxbuf[o + 2] = c[2];
    pxbuf[o + 3] = 255;
    return;
  }
  if (a <= 0) return;
  const da = pxbuf[o + 3] / 255;
  const out = a + da * (1 - a);
  pxbuf[o] = clamp255(Math.round((c[0] * a + pxbuf[o] * da * (1 - a)) / out));
  pxbuf[o + 1] = clamp255(Math.round((c[1] * a + pxbuf[o + 1] * da * (1 - a)) / out));
  pxbuf[o + 2] = clamp255(Math.round((c[2] * a + pxbuf[o + 2] * da * (1 - a)) / out));
  pxbuf[o + 3] = clamp255(Math.round(out * 255));
}

// Fill every BIG pixel whose centre falls inside the (possibly rotated)
// ellipse centred at (cx, cy) in final-image coordinates.
function ell(cx: number, cy: number, rx: number, ry: number, c: RGBA, rot = 0): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const x0 = Math.floor((cx - rx - ry) * SUPER);
  const x1 = Math.ceil((cx + rx + ry) * SUPER);
  const y0 = Math.floor((cy - rx - ry) * SUPER);
  const y1 = Math.ceil((cy + rx + ry) * SUPER);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x / SUPER - cx;
      const py = y / SUPER - cy;
      const lx = px * cos + py * sin;
      const ly = -px * sin + py * cos;
      if ((lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1) put(x, y, c);
    }
  }
}

function disc(cx: number, cy: number, r: number, c: RGBA): void {
  ell(cx, cy, r, r, c);
}

// Filled polygon from final-image-coordinate vertices (even-odd rule).
function poly(pts: Array<[number, number]>, c: RGBA): void {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.floor(minY * SUPER); y <= Math.ceil(maxY * SUPER); y++) {
    for (let x = Math.floor(minX * SUPER); x <= Math.ceil(maxX * SUPER); x++) {
      const fx = x / SUPER;
      const fy = y / SUPER;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i];
        const [xj, yj] = pts[j];
        if (yi > fy !== yj > fy && fx < ((xj - xi) * (fy - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      if (inside) put(x, y, c);
    }
  }
}

// Thick straight segment: stamp discs along it.
function seg(x0: number, y0: number, x1: number, y1: number, w: number, c: RGBA): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(len * SUPER));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    disc(x0 + dx * t, y0 + dy * t, w / 2, c);
  }
}

// Arc of a circle: angles in radians, measured from the +x axis.
function arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGBA): void {
  const span = Math.abs(a1 - a0);
  const steps = Math.max(2, Math.ceil(span * r * SUPER));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    disc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, w / 2, c);
  }
}

// Vertical gradient over the whole canvas, top colour to bottom colour.
function vgrad(top: RGBA, bottom: RGBA): void {
  for (let y = 0; y < BIG; y++) {
    const t = y / (BIG - 1);
    const r = Math.round(top[0] + (bottom[0] - top[0]) * t);
    const g = Math.round(top[1] + (bottom[1] - top[1]) * t);
    const b = Math.round(top[2] + (bottom[2] - top[2]) * t);
    for (let x = 0; x < BIG; x++) {
      const o = (y * BIG + x) * 4;
      pxbuf[o] = r;
      pxbuf[o + 1] = g;
      pxbuf[o + 2] = b;
      pxbuf[o + 3] = 255;
    }
  }
}

// Deterministic pseudo-random stream (fixed seed, so bytes are reproducible).
function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ palette

const CREAM: RGBA = [246, 211, 160, 255]; // puppy fur
const CREAM_DARK: RGBA = [233, 182, 120, 255]; // fur shading
const FUR_DEEP: RGBA = [201, 138, 75, 255]; // ears, shading
const FUR_DEEPER: RGBA = [169, 111, 53, 255]; // inner ear
const BELLY: RGBA = [251, 238, 211, 255]; // muzzle, belly, chest
const NOSE_C: RGBA = [62, 36, 23, 255];
const EYE_DARK: RGBA = [30, 18, 8, 255];
const IRIS: RGBA = [91, 58, 30, 255];
const WHITE: RGBA = [255, 253, 248, 255];
const TONGUE: RGBA = [240, 138, 138, 255];
const BOW_RED: RGBA = [228, 87, 75, 255];
const BOW_DARK: RGBA = [201, 59, 50, 255];
const BLUSH: RGBA = [245, 163, 163, 115];
const RUG: RGBA = [217, 138, 90, 255];
const RUG_IN: RGBA = [227, 161, 115, 255];
const RUG_STITCH: RGBA = [190, 110, 66, 255];
const LEAF: RGBA = [122, 168, 92, 255];
const WING: RGBA = [127, 184, 232, 255];
const WING_EDGE: RGBA = [90, 148, 200, 255];
const SHADOW: RGBA = [90, 50, 20, 42];
const GLOW: RGBA = [255, 255, 255, 46];
const LINE_SOFT: RGBA = [120, 72, 32, 160];

// ------------------------------------------------------------------ scene

function drawBackground(): void {
  vgrad([255, 248, 236, 255], [247, 223, 175, 255]);
  // Warm morning glow, top-left.
  disc(180, 130, 330, GLOW);
  disc(180, 130, 210, [255, 255, 255, 60]);
  // Faint bokeh dots, low and out of the way.
  disc(880, 180, 26, [255, 255, 255, 40]);
  disc(930, 300, 16, [255, 255, 255, 34]);
  disc(120, 700, 20, [255, 255, 255, 30]);
  disc(90, 320, 12, [255, 255, 255, 30]);
}

function drawRug(): void {
  ell(512, 872, 392, 102, RUG);
  ell(512, 872, 332, 82, RUG_IN);
  // Stitched ring around the inner rug.
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    disc(512 + Math.cos(a) * 362, 872 + Math.sin(a) * 92, 4, RUG_STITCH);
  }
}

function drawTail(): void {
  // Wagging tail: one continuous curl, drawn as thick joined segments so
  // the curve reads as a tail instead of a string of separate balls. The
  // base starts tucked behind the body's right edge, clear of the haunch.
  const spine: Array<[number, number, number]> = [
    [700, 812, 30],
    [752, 788, 28],
    [800, 748, 26],
    [840, 700, 23],
    [862, 644, 19],
  ];
  for (let i = 0; i + 1 < spine.length; i++) {
    const [x0, y0, r0] = spine[i];
    const [x1, y1, r1] = spine[i + 1];
    seg(x0, y0, x1, y1, r0 + r1, CREAM);
  }
  for (const [x, y, r] of spine) disc(x, y, r, CREAM);
  disc(862, 644, 19, FUR_DEEP); // caramel tip
  disc(856, 632, 8, [255, 253, 248, 200]); // tip highlight
}

function drawBody(): void {
  ell(512, 745, 186, 166, CREAM);
  // Belly patch.
  ell(512, 782, 118, 118, BELLY);
  // Chest fluff: three soft bumps where neck meets chest.
  disc(452, 668, 34, CREAM);
  disc(512, 652, 38, CREAM);
  disc(572, 668, 34, CREAM);
  // Haunch shading on the lower sides, tucked under the body edge so the
  // tail's base clears it instead of colliding with it on the rug.
  ell(360, 830, 74, 52, CREAM_DARK, 0.5);
  ell(648, 836, 60, 46, CREAM_DARK, -0.5);
}

function drawEars(): void {
  // Floppy ears hang beside the head, tips reaching the cheeks.
  ell(306, 478, 62, 148, FUR_DEEP, 0.48);
  ell(718, 478, 62, 148, FUR_DEEP, -0.48);
  // Inner ear, darker and smaller.
  ell(312, 490, 34, 104, FUR_DEEPER, 0.48);
  ell(712, 490, 34, 104, FUR_DEEPER, -0.48);
  // Ear-tip highlights.
  ell(292, 400, 20, 44, [224, 164, 104, 255], 0.48);
  ell(732, 400, 20, 44, [224, 164, 104, 255], -0.48);
}

function drawHead(): void {
  ell(512, 452, 228, 198, CREAM);
  // Cheek fluff bumps.
  disc(306, 522, 42, CREAM);
  disc(718, 522, 42, CREAM);
  // Forehead tuft: three little spikes between the ears.
  poly(
    [
      [478, 268],
      [496, 236],
      [512, 268],
    ],
    CREAM,
  );
  poly(
    [
      [508, 264],
      [528, 230],
      [544, 266],
    ],
    CREAM,
  );
  // Blush on both cheeks.
  ell(366, 530, 36, 20, BLUSH);
  ell(658, 530, 36, 20, BLUSH);
}

function drawEye(cx: number, cy: number, gazeX = 0, gazeY = 0): void {
  disc(cx, cy, 57, WHITE);
  disc(cx + gazeX, cy + gazeY, 45, IRIS);
  // Iris flecks: a few darker spokes for depth.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    seg(
      cx + gazeX + Math.cos(a) * 26,
      cy + gazeY + Math.sin(a) * 26,
      cx + gazeX + Math.cos(a) * 42,
      cy + gazeY + Math.sin(a) * 42,
      4,
      [70, 42, 20, 255],
    );
  }
  disc(cx + gazeX, cy + gazeY, 29, EYE_DARK);
  disc(cx + gazeX - 15, cy + gazeY - 17, 13, WHITE); // main catchlight
  disc(cx + gazeX + 16, cy + gazeY + 15, 5, WHITE); // second sparkle
  // Upper lid line, soft and thin.
  arc(cx, cy, 57, Math.PI * 1.08, Math.PI * 1.92, 5, [150, 100, 55, 140]);
}

function drawFace(): void {
  // Pip glances toward the butterfly on his right: the gaze makes the
  // wave a moment instead of a pose. The right brow lifts a touch, so
  // the glance reads even at thumbnail size.
  drawEye(414, 438, 22, -6);
  drawEye(610, 438, 22, -6);
  // Eyebrows: two gentle raised arcs, the right one lifted toward the butterfly.
  arc(414, 358, 40, Math.PI * 1.15, Math.PI * 1.85, 7, [181, 122, 62, 255]);
  arc(610, 348, 40, Math.PI * 1.15, Math.PI * 1.85, 7, [181, 122, 62, 255]);
  // Muzzle.
  ell(512, 552, 108, 72, BELLY);
  // Tongue first (it emerges from under the mouth line).
  poly(
    [
      [484, 592],
      [540, 592],
      [548, 640],
      [512, 664],
      [476, 640],
    ],
    TONGUE,
  );
  seg(512, 606, 512, 648, 4, [214, 104, 104, 255]); // tongue groove
  // Nose: soft rounded triangle.
  poly(
    [
      [472, 512],
      [552, 512],
      [536, 542],
      [512, 550],
      [488, 542],
    ],
    NOSE_C,
  );
  disc(500, 520, 8, [255, 255, 255, 130]); // nose shine
  // Philtrum + smile.
  seg(512, 550, 512, 574, 5, NOSE_C);
  arc(486, 566, 26, Math.PI * 0.15, Math.PI * 0.85, 5, NOSE_C);
  arc(538, 566, 26, Math.PI * 0.15, Math.PI * 0.85, 5, NOSE_C);
}

function drawBow(): void {
  // Red bow perched on top of the head, slightly left of centre.
  ell(466, 272, 54, 30, BOW_RED, -0.42);
  ell(558, 272, 54, 30, BOW_RED, 0.42);
  ell(466, 272, 30, 16, [240, 110, 96, 255], -0.42);
  ell(558, 272, 30, 16, [240, 110, 96, 255], 0.42);
  disc(512, 272, 22, BOW_DARK);
  disc(506, 266, 7, [255, 255, 255, 120]);
  // Two ribbon tails hanging onto the forehead.
  poly(
    [
      [500, 290],
      [516, 290],
      [522, 330],
      [508, 322],
    ],
    BOW_RED,
  );
  poly(
    [
      [516, 292],
      [530, 294],
      [542, 328],
      [526, 326],
    ],
    BOW_DARK,
  );
}

function drawPaws(): void {
  // Left paw planted on the rug.
  ell(428, 872, 64, 44, CREAM);
  seg(414, 852, 414, 890, 4, LINE_SOFT);
  seg(440, 850, 440, 890, 4, LINE_SOFT);
  // Right paw raised in a clear wave, up beside the body, not behind it.
  ell(742, 668, 62, 54, CREAM, -0.5);
  // Toe beans on the raised paw, fanned across its top edge.
  disc(712, 632, 9, [232, 176, 106, 255]);
  disc(738, 620, 9, [232, 176, 106, 255]);
  disc(764, 632, 9, [232, 176, 106, 255]);
  disc(738, 652, 13, [232, 176, 106, 255]);
  // Little motion ticks beside the waving paw.
  arc(812, 622, 26, Math.PI * 1.25, Math.PI * 1.75, 5, [217, 160, 91, 200]);
  arc(828, 646, 26, Math.PI * 1.25, Math.PI * 1.75, 5, [217, 160, 91, 160]);
}

// Soft radial wash: stamp concentric discs, largest first, each with the
// same small alpha — the stack accumulates into a smooth linear falloff
// from the centre outward, for warm light or soft shadow volume.
function radialWash(cx: number, cy: number, r: number, c: RGBA, steps = 26): void {
  const stepAlpha = Math.max(1, Math.round(c[3] / steps));
  for (let i = steps; i >= 1; i--) {
    disc(cx, cy, r * (i / steps), [c[0], c[1], c[2], stepAlpha]);
  }
}

function drawFurDetail(): void {
  // Visible fur: short curved strokes inside the ears, across the chest,
  // and along the cheeks, so the coat reads as fur rather than flat fill.
  const rnd = mulberry(777);
  // Ear fur: strokes following each ear's droop.
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const ex = 306 - 18 * t + rnd() * 8;
    const ey = 400 + 130 * t;
    seg(ex, ey, ex + 10 + rnd() * 8, ey + 16, 4, [186, 122, 62, 170]);
    const fx = 718 + 18 * t - rnd() * 8;
    const fy = 400 + 130 * t;
    seg(fx, fy, fx - 10 - rnd() * 8, fy + 16, 4, [186, 122, 62, 170]);
  }
  // Chest fur: soft downward strokes over the belly patch edge.
  for (let i = 0; i < 8; i++) {
    const x = 452 + i * 17 + (rnd() - 0.5) * 6;
    const y = 700 + rnd() * 10;
    seg(x, y, x + (rnd() - 0.5) * 8, y + 14 + rnd() * 8, 4, [224, 168, 106, 150]);
  }
  // Cheek fur: a few strokes where cheek meets muzzle.
  for (let i = 0; i < 5; i++) {
    const x = 392 + i * 9;
    seg(x, 596 + rnd() * 6, x + 6, 612 + rnd() * 6, 3, [224, 168, 106, 140]);
    const x2 = 620 - i * 9;
    seg(x2, 596 + rnd() * 6, x2 - 6, 612 + rnd() * 6, 3, [224, 168, 106, 140]);
  }
}

function drawDaisy(cx: number, cy: number, s: number): void {
  // Soft contact shadow grounds the flower on the rug.
  ell(cx, cy + 36 * s, 22 * s, 6 * s, [120, 70, 35, 60]);
  seg(cx, cy + 8 * s, cx, cy + 34 * s, 5, LEAF);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ell(cx + Math.cos(a) * 15 * s, cy + Math.sin(a) * 15 * s, 11 * s, 8 * s, WHITE, a);
  }
  disc(cx, cy, 10 * s, [247, 201, 72, 255]);
  disc(cx - 3 * s, cy - 3 * s, 3 * s, [255, 230, 130, 255]);
}

function drawButterfly(): void {
  // Tiny blue butterfly fluttering just past the waving paw, clear of the ear.
  const cx = 852;
  const cy = 542;
  ell(cx - 18, cy - 14, 24, 30, WING, -0.5);
  ell(cx + 18, cy - 14, 24, 30, WING, 0.5);
  ell(cx - 14, cy + 16, 15, 20, WING_EDGE, -0.4);
  ell(cx + 14, cy + 16, 15, 20, WING_EDGE, 0.4);
  ell(cx, cy, 6, 26, [60, 60, 80, 255]);
  arc(cx - 4, cy - 26, 12, Math.PI * 1.1, Math.PI * 1.6, 3, [60, 60, 80, 255]);
  arc(cx + 4, cy - 26, 12, Math.PI * 1.4, Math.PI * 1.9, 3, [60, 60, 80, 255]);
  disc(cx - 14, cy - 8, 5, WHITE);
  disc(cx + 14, cy - 8, 5, WHITE);
}

function drawFurTufts(): void {
  // Short darker strokes along the head and body edges: fur texture.
  const rnd = mulberry(20261206);
  const strokes: Array<[number, number, number]> = [];
  for (let i = 0; i < 26; i++) {
    const a = Math.PI * (0.08 + (0.84 * i) / 25);
    const x = 512 + Math.cos(a) * 224;
    const y = 452 - Math.sin(a) * 194;
    strokes.push([x, y, a + Math.PI / 2 + (rnd() - 0.5) * 0.6]);
  }
  for (let i = 0; i < 18; i++) {
    const a = Math.PI * (0.15 + (0.7 * i) / 17);
    const x = 512 + Math.cos(a) * 182;
    const y = 745 - Math.sin(a) * 162;
    strokes.push([x, y, a + Math.PI / 2 + (rnd() - 0.5) * 0.6]);
  }
  for (const [x, y, ang] of strokes) {
    const len = 9 + rnd() * 7;
    seg(
      x - Math.cos(ang) * len * 0.5,
      y - Math.sin(ang) * len * 0.5,
      x + Math.cos(ang) * len * 0.5,
      y + Math.sin(ang) * len * 0.5,
      3,
      [224, 168, 106, 85],
    );
  }
}

function renderScene(): void {
  drawBackground();
  drawRug();
  // Soft contact shadow on the rug, under the puppy.
  ell(512, 852, 244, 40, SHADOW);
  drawTail();
  drawBody();
  drawHead();
  drawEars();
  drawFace();
  drawBow();
  drawPaws();
  drawDaisy(298, 916, 1);
  drawDaisy(742, 930, 0.85);
  drawButterfly();
  drawFurTufts();
  drawFurDetail();
  // Warm directional light from the top-left, soft shadow low-right:
  // the volume the flat fills were missing.
  radialWash(360, 300, 420, [255, 240, 200, 70]);
  radialWash(700, 880, 380, [150, 90, 40, 36]);
  // Gentle warm light wash over the top-left of the whole picture.
  disc(170, 120, 380, [255, 244, 214, 22]);
}

// ------------------------------------------------------------------ PNG out

function crcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}
const CRC_TAB = crcTable();

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TAB[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

// Downsample the 2x buffer to SIZE x SIZE RGBA, then PNG-encode it with a
// per-row filter chosen by the smallest sum of absolute byte values.
function encodePng(): Buffer {
  const rowBytes = SIZE * 4;
  const raw = Buffer.alloc((rowBytes + 1) * SIZE);
  const prev = Buffer.alloc(rowBytes);
  for (let y = 0; y < SIZE; y++) {
    const row = Buffer.alloc(rowBytes);
    for (let x = 0; x < SIZE; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SUPER; sy++) {
        for (let sx = 0; sx < SUPER; sx++) {
          const o = ((y * SUPER + sy) * BIG + x * SUPER + sx) * 4;
          r += pxbuf[o];
          g += pxbuf[o + 1];
          b += pxbuf[o + 2];
          a += pxbuf[o + 3];
        }
      }
      const n = SUPER * SUPER;
      const o = x * 4;
      row[o] = Math.round(r / n);
      row[o + 1] = Math.round(g / n);
      row[o + 2] = Math.round(b / n);
      row[o + 3] = Math.round(a / n);
    }
    // Try filters 0 (none), 1 (sub), 2 (up), 4 (paeth); keep the cheapest.
    let bestType = 0;
    let bestRow: Buffer = row;
    let bestScore = Infinity;
    for (const ft of [0, 1, 2, 4]) {
      const f = Buffer.alloc(rowBytes);
      for (let i = 0; i < rowBytes; i++) {
        const left = i >= 4 ? row[i - 4] : 0;
        const up = prev[i];
        const upLeft = i >= 4 ? prev[i - 4] : 0;
        let pred = 0;
        if (ft === 1) pred = left;
        else if (ft === 2) pred = up;
        else if (ft === 4) {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        }
        f[i] = (row[i] - pred) & 0xff;
      }
      let score = 0;
      for (let i = 0; i < rowBytes; i++) {
        const s = f[i] >= 128 ? f[i] - 256 : f[i];
        score += Math.abs(s);
      }
      if (score < bestScore) {
        bestScore = score;
        bestType = ft;
        bestRow = f;
      }
    }
    raw[y * (rowBytes + 1)] = bestType;
    bestRow.copy(raw, y * (rowBytes + 1) + 1);
    row.copy(prev);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------------ main

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  fs.mkdirSync(outDir, { recursive: true });
  renderScene();
  const png = encodePng();
  // Clear only the output directory's own contents, never the directory.
  for (const name of fs.readdirSync(outDir)) {
    fs.rmSync(path.join(outDir, name), { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(outDir, "entry.png"), png);
  console.log(`wrote ${png.length} bytes to ${path.join(outDir, "entry.png")}`);
}

main();
