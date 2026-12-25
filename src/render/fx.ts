import type { Grade } from '../core/types';
import { judgeColor, type Theme } from './theme';
import { pixelText, snap } from './sprites';

export const GRADE_LABEL: Record<Grade, string> = {
  perfect: 'PERFECT',
  great: 'GREAT',
  ok: 'OK',
  miss: 'MISS',
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  spark: boolean;
}

interface Ring {
  x: number;
  y: number;
  born: number;
  color: string;
}

interface Text {
  x: number;
  y: number;
  born: number;
  label: string;
  color: string;
  /** 判定下方的小字：偏早/偏晚多少毫秒；无则不画 */
  sub: string | null;
}

/** 像素风命中特效：方块粒子、菱形冲击环、描边判定文字 */
export class FxLayer {
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private texts: Text[] = [];
  private px = 8;

  constructor(private theme: Theme) {}

  setTheme(theme: Theme): void {
    this.theme = theme;
  }

  setPixel(px: number): void {
    this.px = Math.max(2, Math.round(px));
  }

  clear(): void {
    this.particles = [];
    this.rings = [];
    this.texts = [];
  }

  burst(x: number, y: number, grade: Grade, now: number, laneW: number, deltaMs?: number): void {
    const color = judgeColor(this.theme, grade);
    let sub: string | null = null;
    if (deltaMs !== undefined && (grade === 'miss' || Math.abs(deltaMs) >= 5)) {
      sub = deltaMs > 0 ? `晚 ${deltaMs}ms` : deltaMs < 0 ? `早 ${-deltaMs}ms` : '正好';
    }
    // 同一时刻只显示最新一条判定
    this.texts = [{ x, y, born: now, label: GRADE_LABEL[grade], color, sub }];
    if (grade === 'miss') return;
    this.rings.push({ x, y, born: now, color });
    const n = Math.round(this.theme.canvas.particleCount * (grade === 'perfect' ? 1 : grade === 'great' ? 0.6 : 0.4));
    const spread = laneW * 0.7;
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
      const speed = (grade === 'perfect' ? 1 : 0.75) * (180 + Math.random() * 320);
      const life = 0.3 + Math.random() * 0.35;
      this.particles.push({
        x: x + (Math.random() - 0.5) * spread,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        life,
        maxLife: life,
        color: i % 3 === 0 ? '#ffffff' : color,
        spark: i % 4 === 0,
      });
    }
  }

  step(dt: number, now: number): void {
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    this.rings = this.rings.filter((r) => r.born + 0.3 > now);
    this.texts = this.texts.filter((t) => t.born + 0.7 > now);
  }

  draw(ctx: CanvasRenderingContext2D, now: number, fontUnit: number): void {
    const px = this.px;
    ctx.save();

    // 菱形冲击环：按像素步长扩张
    for (const r of this.rings) {
      const age = now - r.born;
      const t = age / 0.3;
      if (t >= 1) continue;
      const rad = snap(10 + t * 150, px);
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = r.color;
      const steps = Math.round(rad / px);
      for (let k = 0; k <= steps; k++) {
        const a = k * px;
        const b = rad - a;
        ctx.fillRect(r.x + a - px / 2, r.y - b - px / 2, px, px);
        ctx.fillRect(r.x - a - px / 2, r.y - b - px / 2, px, px);
        ctx.fillRect(r.x + a - px / 2, r.y + b - px / 2, px, px);
        ctx.fillRect(r.x - a - px / 2, r.y + b - px / 2, px, px);
      }
    }

    ctx.globalAlpha = 1;
    for (const p of this.particles) {
      const t = 1 - p.life / p.maxLife;
      ctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      ctx.fillStyle = p.color;
      const s = t < 0.5 ? px : px * 0.6;
      const x = snap(p.x, px / 2);
      const y = snap(p.y, px / 2);
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
      if (p.spark && t < 0.5) {
        ctx.fillRect(x - s * 1.5, y - s / 2, s, s);
        ctx.fillRect(x + s * 0.5, y - s / 2, s, s);
        ctx.fillRect(x - s / 2, y - s * 1.5, s, s);
        ctx.fillRect(x - s / 2, y + s * 0.5, s, s);
      }
    }

    // 判定文字：分段弹入，停留后淡出
    for (const tx of this.texts) {
      const age = now - tx.born;
      const pop = age < 0.05 ? 1.5 : age < 0.1 ? 1.25 : 1;
      const fade = age < 0.4 ? 1 : Math.max(0, 1 - (age - 0.4) / 0.3);
      ctx.globalAlpha = fade;
      const ty = tx.y - Math.floor(age * 30);
      pixelText(ctx, tx.label, tx.x, ty, {
        font: this.theme.font,
        size: Math.round(fontUnit * 1.5 * pop),
        fill: tx.color,
        outline: this.theme.outline,
        shadow: 4,
        bold: true,
      });
      if (tx.sub) {
        pixelText(ctx, tx.sub, tx.x, ty + Math.round(fontUnit * 1.25), {
          font: this.theme.font,
          size: fontUnit,
          fill: this.theme.fgMuted,
          outline: this.theme.outline,
        });
      }
    }
    ctx.restore();
  }
}
