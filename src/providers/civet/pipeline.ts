/**
 * 10 Hz 气压 → 收缩/舒张事件 的处理流水线（纯逻辑，可单测）：
 *   伪迹剔除 → 一阶低通 → 自适应基线（仅静息）→ 归一化 → 双阈值滞回状态机 → 线性插值事件时刻
 * 参数为起点值，需用真实设备数据校准；不存在通用生理标准。
 */
export type PressureState = 'rest' | 'rise' | 'hold' | 'fall';

export interface PipelineParams {
  /** 一阶低通系数 α（0..1）；Ts=100ms 时 α=0.5 ≈ τ 100ms */
  alpha: number;
  /** 基线自适应系数 / 样本（仅静息时更新），0.02 ≈ 5s 时间常数 */
  beta: number;
  /** 最大舒适收缩的峰值 ΔkPa（来自标定） */
  refKpa: number;
  /** 进入收缩的阈值（× ref） */
  thetaHi: number;
  /** 退出收缩的阈值 = thetaLoRatio × thetaHi（滞回） */
  thetaLoRatio: number;
  /** 进入/退出所需的最短驻留样本数（防抖，2 ≈ 200ms） */
  minDwell: number;
  /** 伪迹阈 = max(artifactSigma × σ_noise, artifactMinRatio × ref)：单步跳变超过一次收缩峰值才算伪迹 */
  artifactSigma: number;
  artifactMinRatio: number;
  /** 连续多少个样本被判为伪迹后视为"真实阶跃"（归零、重新佩戴）并重新同步基线 */
  artifactResync: number;
}

export const DEFAULT_PARAMS: PipelineParams = {
  alpha: 0.5,
  beta: 0.02,
  refKpa: 5,
  thetaHi: 0.35,
  thetaLoRatio: 0.5,
  minDwell: 2,
  artifactSigma: 8,
  artifactMinRatio: 1.0,
  artifactResync: 3,
};

export interface PipelineEvent {
  type: 'contract' | 'release';
  /** 插值后的穿越时刻（performance.now 秒） */
  t: number;
  p: number;
}

export interface Sample {
  thresholdKpa?: number;
  offsetMs?: number;
  t: number;
  raw: number;
  y: number;
  base: number;
  deltaKpa: number;
  p: number;
  state: PressureState;
  contracted: boolean;
  artifact: boolean;
  event?: PipelineEvent;
}

function interp(t0: number, p0: number, t1: number, p1: number, theta: number): number {
  if (p1 === p0) return t1;
  const f = (theta - p0) / (p1 - p0);
  return t0 + Math.min(1, Math.max(0, f)) * (t1 - t0);
}

export class PressurePipeline {
  private initialized = false;
  private y = 0;
  private base = 0;
  private p = 0;
  private contracted = false;
  private state: PressureState = 'rest';
  private prevT = 0;
  private prevP = 0;
  private hiCandidate: number | null = null;
  private loCandidate: number | null = null;
  private dwell = 0;
  private nMean = 0;
  private nVar = 0;
  private nCount = 0;
  /** 相邻样本差分噪声估计：不受基线慢漂移影响 */
  private stepVarSum = 0;
  private stepCount = 0;
  private prevY = 0;
  private last: Sample | null = null;
  private artStreak = 0;

  constructor(public params: PipelineParams) {}

  get thetaHiNorm(): number {
    return this.params.thetaHi;
  }

  get thetaLoNorm(): number {
    return this.params.thetaHi * this.params.thetaLoRatio;
  }

  /** 静息噪声 σ（kPa）；样本不足时为 0 */
  get noiseSigmaKpa(): number {
    return this.nCount >= 10 ? Math.sqrt(this.nVar / this.nCount) : 0;
  }

  /** 采样间抖动 σ（kPa，由相邻差分估计，÷√2）；样本不足时为 0。用于触发阈，不会被慢漂移抬高 */
  get stepSigmaKpa(): number {
    return this.stepCount >= 10 ? Math.sqrt(this.stepVarSum / this.stepCount / 2) : 0;
  }

  get current(): Sample | null {
    return this.last;
  }

  get isContracted(): boolean {
    return this.contracted;
  }

  setParams(patch: Partial<PipelineParams>): void {
    this.params = { ...this.params, ...patch };
  }

  /** 用当前值重新初始化基线（归零/标定开始时调用） */
  reset(): void {
    this.initialized = false;
    this.contracted = false;
    this.state = 'rest';
    this.hiCandidate = null;
    this.loCandidate = null;
    this.dwell = 0;
    this.nMean = 0;
    this.nVar = 0;
    this.nCount = 0;
    this.stepVarSum = 0;
    this.stepCount = 0;
  }

  push(t: number, raw: number): Sample {
    if (!this.initialized) {
      this.initialized = true;
      this.y = raw;
      this.base = raw;
      this.p = 0;
      this.prevT = t;
      this.prevP = 0;
      const s: Sample = { t, raw, y: raw, base: raw, deltaKpa: 0, p: 0, state: 'rest', contracted: false, artifact: false };
      this.last = s;
      return s;
    }

    // 伪迹剔除：相邻样本跳变过大时沿用上一次滤波值
    const sigma = this.noiseSigmaKpa;
    const threshold = Math.max(this.params.artifactSigma * sigma, this.params.artifactMinRatio * this.params.refKpa);
    let x = raw;
    let artifact = false;
    if (Math.abs(raw - this.y) > threshold) {
      this.artStreak++;
      if (this.artStreak < this.params.artifactResync) {
        // 单点尖峰：保持上一帧滤波值
        x = this.y;
        artifact = true;
      } else {
        // 连续多帧都"跳变"＝信号真的换了水平（归零 / 重新佩戴）：
        // 直接跟上，并把基线平移同样的量，避免卡死或伪造一次收缩
        const step = raw - this.y;
        this.y = raw;
        this.base += step;
        this.prevP = this.p;
        x = raw;
        this.artStreak = 0;
      }
    } else {
      this.artStreak = 0;
    }

    // 一阶低通
    this.y += this.params.alpha * (x - this.y);

    // 基线与噪声估计：仅静息
    if (!this.contracted) {
      this.base += this.params.beta * (this.y - this.base);
      const d = this.y - this.base;
      this.nCount++;
      const dn = d - this.nMean;
      this.nMean += dn / this.nCount;
      this.nVar += dn * (d - this.nMean);
      const dy = this.y - this.prevY;
      this.stepVarSum += dy * dy;
      this.stepCount++;
    }
    this.prevY = this.y;

    this.p = this.params.refKpa > 0 ? (this.y - this.base) / this.params.refKpa : 0;

    const hi = this.thetaHiNorm;
    const lo = this.thetaLoNorm;
    let event: PipelineEvent | undefined;

    if (!this.contracted) {
      if (this.prevP <= hi && this.p > hi && this.hiCandidate === null) {
        this.hiCandidate = interp(this.prevT, this.prevP, t, this.p, hi);
      }
      if (this.p > hi) {
        this.dwell++;
        if (this.dwell >= this.params.minDwell) {
          this.contracted = true;
          event = { type: 'contract', t: this.hiCandidate ?? t, p: this.p };
          this.dwell = 0;
          this.loCandidate = null;
        }
      } else {
        this.dwell = 0;
        this.hiCandidate = null;
      }
    } else {
      if (this.prevP >= lo && this.p < lo && this.loCandidate === null) {
        this.loCandidate = interp(this.prevT, this.prevP, t, this.p, lo);
      }
      if (this.p < lo) {
        this.dwell++;
        if (this.dwell >= this.params.minDwell) {
          this.contracted = false;
          event = { type: 'release', t: this.loCandidate ?? t, p: this.p };
          this.dwell = 0;
          this.hiCandidate = null;
        }
      } else {
        this.dwell = 0;
        this.loCandidate = null;
      }
    }

    this.state = this.contracted ? (this.p < hi ? 'fall' : 'hold') : this.p > lo ? 'rise' : 'rest';
    this.prevT = t;
    this.prevP = this.p;

    const s: Sample = { t, raw, y: this.y, base: this.base, deltaKpa: this.y - this.base, p: this.p, state: this.state, contracted: this.contracted, artifact, event };
    this.last = s;
    return s;
  }
}
