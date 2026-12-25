/**
 * 开发/演示用"模拟灵猫"：按住空格即合成一条带上升/下降沿的 100ms 气压采样流，
 * 让整条传感器路径在没有真机时也能验证。
 */
export class SimulatedCivet {
  onSample: ((tPerf: number, kpa: number) => void) | null = null;
  /** 收缩幅度（kPa），默认与 pipeline 的 ref 一致 */
  amplitude = 5;
  /** 静息噪声幅度（kPa，峰值） */
  noise = 0.04;

  private timer = 0;
  private level = 0;
  private target = 0;
  private down = false;
  private readonly keys = new Set<string>();

  get isActive(): boolean {
    return this.timer !== 0;
  }

  get isDown(): boolean {
    return this.down;
  }

  start(): void {
    if (this.timer) return;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.timer = window.setInterval(() => this.tick(), 100);
  }

  stop(): void {
    if (!this.timer) return;
    window.clearInterval(this.timer);
    this.timer = 0;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.down = false;
    this.target = 0;
  }

  press(): void {
    if (this.down) return;
    this.down = true;
    this.target = this.amplitude;
  }

  release(): void {
    if (!this.down) return;
    this.down = false;
    this.target = 0;
  }

  private tick(): void {
    // 一阶动力学：τ ≈ 130ms，接近真实盆底收缩的上升时间量级
    this.level += 0.6 * (this.target - this.level);
    const n = (Math.random() * 2 - 1) * this.noise;
    this.onSample?.(performance.now() / 1000, this.level + n);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLElement && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (e.code === 'Space' || e.code === 'KeyJ') {
      e.preventDefault();
      if (!e.repeat) {
        this.keys.add(e.code);
        this.press();
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space' || e.code === 'KeyJ') {
      e.preventDefault();
      this.keys.delete(e.code);
      if (this.keys.size === 0) this.release();
    }
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.release();
  };
}
