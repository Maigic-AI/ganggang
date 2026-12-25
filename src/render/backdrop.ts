import { beatAt } from './beat';
import type { Theme } from './theme';

interface Star {
  x: number;
  y: number;
  tw: number;
  big: boolean;
}

interface Building {
  x: number;
  w: number;
  h: number;
  ant: number;
  win: { x: number; y: number; p: number }[];
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpColor(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const bb = Math.round(b1 + (b2 - b1) * t);
  return `rgb(${r},${g},${bb})`;
}

/**
 * 低分辨率像素夜景：分带渐变 + 星空 + 像素月亮 + 两层城市剪影（窗灯随节拍亮起）。
 * 坐标单位是"美术像素"，由调用方决定一个像素对应多少屏幕像素。
 */
export class PixelScene {
  W = 0;
  H = 0;
  private stars: Star[] = [];
  private layers: Building[][] = [];
  private craters: { dx: number; dy: number; r: number }[] = [];

  resize(W: number, H: number, theme: Theme): void {
    if (W === this.W && H === this.H && this.layers.length) return;
    this.W = W;
    this.H = H;
    const c = theme.canvas;
    this.stars = Array.from({ length: c.stars }, () => ({
      x: Math.random() * W,
      y: Math.random() * H * 0.6,
      tw: Math.random() * 3,
      big: Math.random() < 0.18,
    }));
    this.layers = c.skyline.map((L) => {
      const out: Building[] = [];
      let x = -2;
      while (x < W + 2) {
        const w = 6 + Math.floor(Math.random() * 9);
        const h = Math.round((L.minH + Math.random() * (L.maxH - L.minH)) * H);
        const win: Building['win'] = [];
        for (let wy = 3; wy < h - 3; wy += 3) {
          for (let wx = 2; wx < w - 2; wx += 3) if (Math.random() < 0.6) win.push({ x: wx, y: wy, p: Math.random() });
        }
        out.push({ x, w, h, ant: Math.random() < 0.25 ? 2 + Math.floor(Math.random() * 4) : 0, win });
        x += w + (Math.random() < 0.3 ? 1 : 0);
      }
      return out;
    });
    this.craters = [
      { dx: -0.35, dy: -0.2, r: 0.16 },
      { dx: 0.25, dy: 0.1, r: 0.12 },
      { dx: -0.1, dy: 0.4, r: 0.09 },
    ];
  }

  draw(ctx: CanvasRenderingContext2D, theme: Theme, t: number, pulse: number, dt: number): void {
    const { W, H } = this;
    const c = theme.canvas;

    // 分带渐变
    const bands = 6;
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = lerpColor(c.bgGradient[0], c.bgGradient[1], i / (bands - 1));
      const y0 = Math.floor((H * i) / bands);
      const y1 = Math.floor((H * (i + 1)) / bands);
      ctx.fillRect(0, y0, W, y1 - y0);
      if (i > 0) {
        // 带间抖动过渡
        ctx.fillStyle = lerpColor(c.bgGradient[0], c.bgGradient[1], (i - 0.5) / (bands - 1));
        for (let x = (y0 & 1); x < W; x += 2) ctx.fillRect(x, y0, 1, 1);
      }
    }

    // 星空
    for (const s of this.stars) {
      s.y += dt * 0.6;
      if (s.y > H * 0.65) {
        s.y = 0;
        s.x = Math.random() * W;
      }
      const on = (t * 2 + s.tw) % 3 < 2;
      const x = Math.floor(s.x);
      const y = Math.floor(s.y);
      ctx.globalAlpha = on ? 0.95 : 0.35 + pulse * 0.3;
      ctx.fillStyle = c.starColor;
      ctx.fillRect(x, y, 1, 1);
      if (s.big) {
        ctx.fillRect(x - 1, y, 1, 1);
        ctx.fillRect(x + 1, y, 1, 1);
        ctx.fillRect(x, y - 1, 1, 1);
        ctx.fillRect(x, y + 1, 1, 1);
      }
    }
    ctx.globalAlpha = 1;

    // 月亮
    const R = Math.max(6, Math.round(c.moon.r * Math.min(W, H) * 1.4));
    const cx = Math.round(c.moon.x * W);
    const cy = Math.round(c.moon.y * H);
    for (let dy = -R; dy <= R; dy++) {
      const hw = Math.floor(Math.sqrt(R * R - dy * dy));
      const y = cy + dy;
      for (let dx = -hw; dx <= hw; dx++) {
        const shade = (dx * 0.8 + dy * 0.6 > R * 0.45 && ((dx + dy) & 1) === 0) || this.inCrater(dx, dy, R);
        ctx.fillStyle = shade ? c.moon.shade : c.moon.color;
        ctx.fillRect(cx + dx, y, 1, 1);
      }
    }
    if (pulse > 0.35) {
      ctx.globalAlpha = (pulse - 0.35) * 0.6;
      ctx.fillStyle = theme.accent2;
      const R2 = R + 2;
      for (let i = 0; i <= R2; i += 1) {
        const hw = Math.floor(Math.sqrt(R2 * R2 - i * i));
        ctx.fillRect(cx - hw, cy - i, 1, 1);
        ctx.fillRect(cx + hw, cy - i, 1, 1);
        ctx.fillRect(cx - hw, cy + i, 1, 1);
        ctx.fillRect(cx + hw, cy + i, 1, 1);
      }
      ctx.globalAlpha = 1;
    }

    // 城市剪影（远 → 近）
    c.skyline.forEach((L, li) => {
      const layer = this.layers[li] ?? [];
      for (const b of layer) {
        const top = H - b.h;
        ctx.fillStyle = L.color;
        ctx.fillRect(b.x, top, b.w, b.h);
        if (b.ant) ctx.fillRect(b.x + Math.floor(b.w / 2), top - b.ant, 1, b.ant);
        ctx.fillStyle = L.windows;
        for (const w of b.win) {
          if (w.p < L.density + 0.4 * pulse * (li === 0 ? 1 : 0.5)) ctx.fillRect(b.x + w.x, top + w.y, 1, 2);
        }
      }
    });
  }

  private inCrater(dx: number, dy: number, R: number): boolean {
    for (const c of this.craters) {
      const ddx = dx - c.dx * R;
      const ddy = dy - c.dy * R;
      const rr = c.r * R;
      if (ddx * ddx + ddy * ddy < rr * rr) return true;
    }
    return false;
  }
}

/** DOM 页面背后常驻的像素夜景画布 */
export class Backdrop {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly low = document.createElement('canvas');
  private readonly lctx: CanvasRenderingContext2D = this.low.getContext('2d')!;
  private readonly scene = new PixelScene();
  private raf = 0;
  private last = 0;
  private time = 0;
  private w = 0;
  private h = 0;
  active = true;

  constructor(private theme: Theme, private readonly px = 4) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'backdrop';
    this.ctx = this.canvas.getContext('2d')!;
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
    this.scene.resize(0, 0, theme);
    this.resize();
  }

  mount(parent: HTMLElement): void {
    parent.appendChild(this.canvas);
    this.resize();
    window.addEventListener('resize', this.resize);
    this.raf = requestAnimationFrame(this.frame);
  }

  unmount(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.canvas.remove();
  }

  resize = (): void => {
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(this.w * dpr));
    this.canvas.height = Math.max(1, Math.round(this.h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.low.width = Math.max(1, Math.ceil(this.w / this.px));
    this.low.height = Math.max(1, Math.ceil(this.h / this.px));
    this.scene.resize(this.low.width, this.low.height, this.theme);
  };

  private frame = (ts: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.last ? Math.min(0.1, (ts - this.last) / 1000) : 0;
    this.last = ts;
    if (!this.active) return;
    this.time += dt;
    const c = this.theme.canvas;
    const b = beatAt(this.time, c.menuBpm, 0, c.beatsPerBar);
    this.scene.draw(this.lctx, this.theme, this.time, b.pulse * c.beatPulse, dt);
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.low, 0, 0, this.w, this.h);
  };
}
