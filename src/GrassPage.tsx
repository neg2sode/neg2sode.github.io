import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from './locale';

// ─────────────────────────────────────────────────────────────────────────────
//  #/cao — a screenful of the character 草 rains down, sinks into the ground,
//  grows back as grass, and mint ice cream pops out of the grass. One canvas,
//  three beats, no text. Colours are read from the site's CSS variables, so the
//  page follows the day / night palette (the mint is a tint of the teal accent).
// ─────────────────────────────────────────────────────────────────────────────

const TAU = Math.PI * 2;
const FONT =
  "'Source Serif 4 Variable', 'Noto Serif SC', 'Songti SC', 'Noto Serif CJK SC', Georgia, serif";

type RGB = [number, number, number];

interface Palette {
  bg: RGB;
  bgRaised: RGB;
  muted: RGB;
  faint: RGB;
  lineStrong: RGB;
  accent: RGB;
  accentBright: RGB;
  cone: RGB;
  coneDeep: RGB;
  choco: RGB;
  mint: RGB;
  mintDeep: RGB;
  mintSoft: RGB;
}

function parseColor(value: string): RGB | null {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) {
    return [
      parseInt(v.slice(1, 3), 16),
      parseInt(v.slice(3, 5), 16),
      parseInt(v.slice(5, 7), 16),
    ];
  }
  if (/^#[0-9a-f]{3}$/i.test(v)) {
    return [
      parseInt(v[1] + v[1], 16),
      parseInt(v[2] + v[2], 16),
      parseInt(v[3] + v[3], 16),
    ];
  }
  return null;
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rgba(c: RGB, a = 1): string {
  return `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a})`;
}

function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: RGB) => parseColor(cs.getPropertyValue(name)) ?? fallback;
  const accent = read('--accent', [3, 191, 165]);
  const accentBright = read('--accent-bright', [47, 212, 189]);
  const white: RGB = [255, 255, 255];
  const ink: RGB = [10, 10, 10];
  return {
    bg: read('--bg', [29, 29, 29]),
    bgRaised: read('--bg-raised', [35, 35, 35]),
    muted: read('--muted', [177, 177, 177]),
    faint: read('--faint', [112, 112, 112]),
    lineStrong: read('--line-strong', [74, 74, 74]),
    accent,
    accentBright,
    cone: read('--cone', [217, 161, 92]),
    coneDeep: read('--cone-deep', [156, 106, 47]),
    choco: read('--choco', [23, 18, 15]),
    mint: mix(accent, white, 0.34),
    mintDeep: mix(accent, ink, 0.58),
    mintSoft: mix(accent, white, 0.62),
  };
}

// ── Small maths kit ───────────────────────────────────────────────────────────
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);
const easeOutBack = (p: number) => 1 + 2.6 * Math.pow(p - 1, 3) + 1.6 * Math.pow(p - 1, 2);
const easeInQuad = (p: number) => p * p;
const smoothstep = (a: number, b: number, x: number) => {
  const p = clamp((x - a) / (b - a), 0, 1);
  return p * p * (3 - 2 * p);
};

// ── Scene model ───────────────────────────────────────────────────────────────
interface Blade {
  x: number;
  groundY: number;
  height: number;
  lean: number;
  phase: number;
  width: number;
  color: 0 | 1 | 2;
  alpha: number;
  growAt: number;
  front: boolean;
}
interface Glyph {
  x: number;
  y: number;
  groundY: number;
  size: number;
  rot: number;
  appearAt: number;
  morphAt: number;
  accent: boolean;
  alpha: number;
}
interface Chip {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
}
interface Cream {
  x: number;
  y: number;
  unit: number;
  phase: number;
  popAt: number;
  index: number;
  hasGlyph: boolean;
  tilt: number;
  chips: Chip[];
}
interface Mote {
  x: number;
  y: number;
  size: number;
  phase: number;
}
interface Scene {
  w: number;
  h: number;
  margin: number;
  groundY: number;
  glyphs: Glyph[];
  blades: Blade[];
  creams: Cream[];
  motes: Mote[];
}

function buildScene(w: number, h: number): Scene {
  const rand = mulberry32(0x1b873593);
  const groundY = h * 0.8;
  const margin = Math.max(14, w * 0.05);
  const usable = w - margin * 2;
  const glyphs: Glyph[] = [];
  const blades: Blade[] = [];

  // Every blade starts life as a 草 glyph that falls onto the same spot.
  // Grass gets its own height budget so tall screens still feel like a field.
  const grassBase = Math.min(h * 0.3, w * 0.9);
  const count = Math.round(clamp((w * h) / 4500, 52, 175));
  const glyphUnit = clamp(w * 0.04, 14, 40);
  for (let i = 0; i < count; i++) {
    const x = margin + usable * ((i + 0.5) / count) + (rand() - 0.5) * (usable / count) * 0.6;
    const morphAt = 2.0 + (x / w) * 1.25 + rand() * 0.25;
    glyphs.push({
      x: clamp(x + (rand() - 0.5) * w * 0.1, 8, w - 8),
      y: h * (0.06 + rand() * 0.68),
      groundY,
      size: glyphUnit * (0.5 + rand() * 1.8),
      rot: (rand() - 0.5) * 0.5,
      appearAt: rand() * 1.5,
      morphAt,
      accent: rand() < 0.15,
      alpha: 0.3 + rand() * 0.65,
    });

    const front = rand() < 0.12;
    const tall = !front && rand() < 0.12;
    const height =
      grassBase * (tall ? 0.85 + rand() * 0.35 : 0.32 + rand() * 0.65) * (front ? 0.45 : 1);
    blades.push({
      x,
      groundY,
      height,
      lean: (rand() - 0.5) * height * 0.5,
      phase: rand() * TAU,
      width: 1 + rand() * 1.4,
      color: rand() < 0.62 ? 0 : rand() < 0.6 ? 1 : 2,
      alpha: 0.5 + rand() * 0.5,
      growAt: morphAt + 0.18,
      front,
    });

    if (rand() < (count > 120 ? 0.55 : 0.72)) {
      const h2 = height * (0.35 + rand() * 0.35);
      blades.push({
        x: x + (rand() < 0.5 ? -1 : 1) * (2 + rand() * 5),
        groundY,
        height: h2,
        lean: (rand() - 0.5) * h2 * 0.6,
        phase: rand() * TAU,
        width: 0.7 + rand() * 0.9,
        color: rand() < 0.5 ? 0 : 2,
        alpha: 0.4 + rand() * 0.5,
        growAt: morphAt + 0.26 + rand() * 0.2,
        front: false,
      });
    }
  }

  const creams: Cream[] = [];
  const creamCount = Math.round(clamp(w / 160, 5, 8));
  for (let j = 0; j < creamCount; j++) {
    const unit = Math.min(h * (0.24 + rand() * 0.08), w * 0.36);
    const chips: Chip[] = [];
    for (let k = 0; k < 9; k++) {
      const angle = rand() * TAU;
      const dist = Math.sqrt(rand()) * 0.2 * unit;
      chips.push({
        x: Math.cos(angle) * dist,
        y: -0.82 * unit + Math.sin(angle) * dist * 0.75,
        rx: unit * (0.016 + rand() * 0.016),
        ry: unit * (0.009 + rand() * 0.011),
        rot: rand() * TAU,
      });
    }
    creams.push({
      x:
        margin +
        usable * ((j + 0.5) / creamCount) +
        (rand() - 0.5) * (usable / creamCount) * 0.45,
      y: groundY + h * 0.01,
      unit,
      phase: rand() * TAU,
      popAt: 4.05 + j * 0.15,
      index: j,
      hasGlyph: rand() < 0.7,
      tilt: (rand() - 0.5) * 0.12,
      chips,
    });
  }

  const motes: Mote[] = [];
  const moteCount = Math.round(clamp(w / 50, 24, 40));
  for (let k = 0; k < moteCount; k++) {
    motes.push({
      x: margin + rand() * usable,
      y: groundY - h * (0.04 + rand() * 0.4),
      size: 0.7 + rand() * 1.9,
      phase: rand() * TAU,
    });
  }

  return { w, h, margin, groundY, glyphs, blades, creams, motes };
}

// ── Painting ──────────────────────────────────────────────────────────────────
function drawBlade(ctx: CanvasRenderingContext2D, b: Blade, t: number, pal: Palette) {
  const p = smoothstep(b.growAt, b.growAt + 0.55, t);
  if (p <= 0) return;
  const grow = easeOutCubic(p);
  const height = b.height * grow;
  const sway = Math.sin(t * 1.25 + b.phase) * 0.65 + Math.sin(t * 0.55 + b.phase * 1.9) * 0.35;
  const tipX = b.x + b.lean * grow + sway * height * 0.12 * grow;
  const tipY = b.groundY - height;
  const ctrlX = b.x + b.lean * 0.35 + sway * height * 0.03;
  const ctrlY = b.groundY - height * 0.55;
  const width = b.width * (0.7 + grow * 0.5);
  const color = b.color === 0 ? pal.accent : b.color === 1 ? pal.accentBright : pal.mint;
  ctx.beginPath();
  ctx.moveTo(b.x - width, b.groundY);
  ctx.quadraticCurveTo(ctrlX - width * 0.3, ctrlY, tipX, tipY);
  ctx.quadraticCurveTo(ctrlX + width * 0.6, ctrlY, b.x + width, b.groundY);
  ctx.closePath();
  ctx.fillStyle = rgba(color, b.alpha * 0.9);
  ctx.fill();
}

function drawGlyph(ctx: CanvasRenderingContext2D, g: Glyph, t: number, pal: Palette) {
  const appear = clamp((t - g.appearAt) / 0.32, 0, 1);
  if (appear <= 0) return;
  const sink = clamp((t - g.morphAt) / 0.55, 0, 1);
  if (sink >= 1) return;
  const scale = easeOutBack(appear) * (1 - easeInQuad(sink));
  if (scale <= 0.02) return;

  // Fall onto the ground, shrink into it, then a blade sprouts there.
  ctx.save();
  ctx.globalAlpha = clamp(1 - sink * 0.9, 0, 1) * (0.28 + g.alpha * 0.72);
  ctx.translate(g.x, g.y + (g.groundY - g.y) * easeInQuad(sink));
  ctx.rotate(g.rot * (1 - sink * 0.6));
  ctx.scale(scale, scale);
  ctx.font = `600 ${g.size}px ${FONT}`;
  ctx.fillStyle = rgba(g.accent ? pal.accent : pal.muted, 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('草', 0, 0);
  ctx.restore();
}

function drawCream(ctx: CanvasRenderingContext2D, c: Cream, t: number, pal: Palette) {
  const p = clamp((t - c.popAt) / 0.8, 0, 1);
  if (p <= 0) return;
  const pop = easeOutBack(p);
  if (pop <= 0.001) return;
  const u = c.unit;
  const bob = p >= 1 ? Math.sin(t * 1.5 + c.phase) * u * 0.012 : 0;

  ctx.save();
  ctx.translate(c.x, c.y + bob);
  ctx.rotate(Math.sin(t * 1.1 + c.phase) * 0.018 + c.tilt * (1 - p));
  ctx.scale(pop, pop);

  // A cold little halo behind the scoop.
  const glow = ctx.createRadialGradient(0, -0.82 * u, 0, 0, -0.82 * u, 0.9 * u);
  glow.addColorStop(0, rgba(pal.mint, 0.14));
  glow.addColorStop(1, rgba(pal.mint, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -0.82 * u, 0.9 * u, 0, TAU);
  ctx.fill();

  // Waffle cone — an actual waffle-cone tan, with black chocolate chips.
  const topY = -0.62 * u;
  const halfW = 0.19 * u;
  const tipY = 0.01 * u;
  ctx.beginPath();
  ctx.moveTo(-halfW, topY);
  ctx.lineTo(0, tipY);
  ctx.lineTo(halfW, topY);
  ctx.closePath();
  ctx.fillStyle = rgba(pal.cone, 1);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = rgba(pal.coneDeep, 0.6);
  ctx.lineWidth = Math.max(0.7, u * 0.007);
  const step = u * 0.07;
  for (let d = -u * 0.6; d <= u * 0.6; d += step) {
    ctx.beginPath();
    ctx.moveTo(d, topY);
    ctx.lineTo(d - u * 0.5, tipY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(d, topY);
    ctx.lineTo(d + u * 0.5, tipY);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(-halfW, topY);
  ctx.lineTo(0, tipY);
  ctx.lineTo(halfW, topY);
  ctx.strokeStyle = rgba(pal.coneDeep, 0.95);
  ctx.lineWidth = Math.max(1, u * 0.01);
  ctx.stroke();

  // The cone's rim.
  ctx.beginPath();
  ctx.ellipse(0, topY, halfW * 1.06, u * 0.045, 0, 0, TAU);
  ctx.fillStyle = rgba(pal.cone, 1);
  ctx.fill();
  ctx.strokeStyle = rgba(pal.coneDeep, 0.8);
  ctx.lineWidth = Math.max(0.8, u * 0.008);
  ctx.stroke();

  // Mint scoop: three overlapping circles make one lumpy blob.
  const grad = ctx.createLinearGradient(0, -1.12 * u, 0, -0.5 * u);
  grad.addColorStop(0, rgba(pal.mintSoft, 1));
  grad.addColorStop(0.5, rgba(pal.mint, 1));
  grad.addColorStop(1, rgba(pal.mint, 0.96));
  ctx.beginPath();
  ctx.arc(0, -0.82 * u, 0.3 * u, 0, TAU);
  ctx.arc(-0.15 * u, -0.7 * u, 0.22 * u, 0, TAU);
  ctx.arc(0.16 * u, -0.72 * u, 0.21 * u, 0, TAU);
  ctx.fillStyle = grad;
  ctx.fill();

  // Drips hanging over the cone.
  ctx.fillStyle = rgba(pal.mint, 1);
  ctx.strokeStyle = rgba(pal.mintDeep, 0.22);
  ctx.lineWidth = Math.max(0.7, u * 0.007);
  ctx.beginPath();
  ctx.ellipse(-0.15 * u, -0.5 * u, 0.06 * u, 0.09 * u, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0.1 * u, -0.53 * u, 0.045 * u, 0.065 * u, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();

  // Chocolate chips sunk into the mint.
  ctx.fillStyle = rgba(pal.choco, 0.95);
  for (const chip of c.chips) {
    ctx.save();
    ctx.translate(chip.x, chip.y);
    ctx.rotate(chip.rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, chip.rx, chip.ry, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // A soft highlight along the top-left of the scoop.
  ctx.beginPath();
  ctx.arc(0, -0.82 * u, 0.2 * u, Math.PI * 1.08, Math.PI * 1.38);
  ctx.strokeStyle = rgba(pal.mintSoft, 0.9);
  ctx.lineWidth = Math.max(1, u * 0.022);
  ctx.lineCap = 'round';
  ctx.stroke();

  // Sometimes one small 草 grows out of the ice cream. Of course it does.
  if (c.hasGlyph) {
    ctx.save();
    ctx.translate(0.13 * u, -1.13 * u);
    ctx.rotate(-0.22);
    ctx.font = `600 ${0.19 * u}px ${FONT}`;
    ctx.fillStyle = rgba(pal.accent, 0.95);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('草', 0, 0);
    ctx.restore();
  }

  ctx.restore();

  // Pop debris: mint crumbs thrown out when the cone breaches the grass.
  const bp = clamp((t - c.popAt - 0.2) / 0.55, 0, 1);
  if (bp > 0 && bp < 1) {
    const dist = u * 0.7 * easeOutCubic(bp);
    for (let k = 0; k < 6; k++) {
      const angle = -Math.PI / 2 + (k - 2.5) * 0.42 + c.phase;
      ctx.beginPath();
      ctx.arc(
        c.x + Math.cos(angle) * dist,
        c.y - 0.82 * u + Math.sin(angle) * dist * 0.8,
        Math.max(0.8, u * 0.012),
        0,
        TAU,
      );
      ctx.fillStyle = rgba(pal.mint, (1 - bp) * 0.6);
      ctx.fill();
    }
  }
}

function drawMotes(ctx: CanvasRenderingContext2D, scene: Scene, t: number, pal: Palette) {
  const fade = smoothstep(4.3, 5.6, t);
  if (fade <= 0) return;
  for (const m of scene.motes) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.9 + m.phase);
    ctx.beginPath();
    ctx.arc(
      m.x + Math.sin(t * 0.45 + m.phase) * 7,
      m.y - Math.sin(t * 0.7 + m.phase) * 11,
      m.size,
      0,
      TAU,
    );
    ctx.fillStyle = rgba(pal.mint, fade * 0.3 * (0.35 + pulse * 0.65));
    ctx.fill();
  }
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  t: number,
  pal: Palette,
) {
  ctx.clearRect(0, 0, scene.w, scene.h);

  // A hairline horizon appears once the grass starts growing.
  const line = smoothstep(2.1, 3.2, t) * 0.45;
  if (line > 0) {
    ctx.beginPath();
    ctx.moveTo(scene.margin, scene.groundY);
    ctx.lineTo(scene.w - scene.margin, scene.groundY);
    ctx.strokeStyle = rgba(pal.lineStrong, line);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  for (const b of scene.blades) if (!b.front) drawBlade(ctx, b, t, pal);
  for (const g of scene.glyphs) drawGlyph(ctx, g, t, pal);
  for (const c of scene.creams) drawCream(ctx, c, t, pal);
  for (const b of scene.blades) if (b.front) drawBlade(ctx, b, t, pal);
  drawMotes(ctx, scene, t, pal);
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function GrassPage() {
  const { t } = useLocale();
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [nonce, setNonce] = useState(0);
  const replay = useCallback(() => setNonce((n) => n + 1), []);

  // Reduced motion: keep the finished picture, drop the timeline.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let scene: Scene | null = null;
    let palette = readPalette();
    let raf = 0;
    let disposed = false;
    let start = performance.now();

    const paint = (time: number) => {
      if (scene) drawScene(ctx, scene, time, palette);
    };

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scene = buildScene(width, height);
      paint(reduced ? 30 : (performance.now() - start) / 1000);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();
    // Canvas text does not reflow on its own: repaint once the CJK subset lands.
    document.fonts.ready.then(() => {
      if (!disposed) paint(reduced ? 30 : (performance.now() - start) / 1000);
    });

    if (!reduced) {
      const tick = () => {
        paint((performance.now() - start) / 1000);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }

    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => {
      palette = readPalette();
      paint(reduced ? 30 : (performance.now() - start) / 1000);
    };
    scheme.addEventListener('change', onScheme);

    const onKey = (e: KeyboardEvent) => {
      if (reduced || e.code !== 'Space' || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.closest('input, textarea, select, button, a') || el.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      start = performance.now();
      paint(0);
    };
    window.addEventListener('keydown', onKey);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      scheme.removeEventListener('change', onScheme);
      window.removeEventListener('keydown', onKey);
    };
  }, [reduced, nonce]);

  return (
    <main className="grass-screen" ref={stageRef}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t(
          'Animated scene: grass characters fall, become grass, and mint ice cream pops out of it.',
          '动画：一堆「草」落下来，长成草，草里冒出薄荷冰淇淋。',
        )}
        onClick={replay}
      />
      {!reduced && (
        <button
          type="button"
          className="grass-replay"
          onClick={replay}
          aria-label={t('Replay', '重播')}
          title={t('Replay', '重播')}
        >
          ↻
        </button>
      )}
    </main>
  );
}
