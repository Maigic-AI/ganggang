import { CIVET_SETTINGS_DEFAULT, type CivetSettings } from '../../core/types';
import type { GameSession } from '../../core/scheduler';
import { AdaptivePressure, INITIAL_KPA, PlayLearner } from './adaptive';
import type { InputEvent, InputProvider } from '../../core/input';
import { CivetBle, webBluetoothSupported } from './ble';
import { DEFAULT_PARAMS, PressurePipeline, type Sample } from './pipeline';
import { SimulatedCivet } from './simulated';

export type CivetStatus = 'unsupported' | 'idle' | 'connecting' | 'connected' | 'stale' | 'disconnected' | 'reconnecting' | 'simulated';

export const STATUS_LABEL: Record<CivetStatus, string> = {
  unsupported: '浏览器不支持',
  idle: '未连接',
  connecting: '连接中…',
  connected: '已连接',
  stale: '信号弱',
  disconnected: '已断开',
  reconnecting: '重连中…',
  simulated: '模拟设备',
};

export const RECONNECT_GUIDE = '若重连失败：关闭灵猫电源 → 关闭电脑蓝牙 → 重新打开两者 → 打开灵猫 → 再点连接。';

const STALE_MS = 1000;
const LOG_MAX = 18_000;

/**
 * 把 BLE 通知（或模拟采样流）经 pipeline 转为 press/release 事件，实现 InputProvider。
 * 自动模式用首次跨过局部升幅的采样时刻，旧版手动模式使用插值时刻。
 */
export class CivetProvider implements InputProvider {
  readonly label = '灵猫传感器';
  /** 等待时间补偿后的事件到达，不扩大命中窗口。 */
  readonly lateGraceSec = 0.6;
  status: CivetStatus = webBluetoothSupported() ? 'idle' : 'unsupported';
  battery: number | null = null;
  latest: Sample | null = null;
  /** 自上次重置基线以来 ΔkPa 的范围（诊断用：看收缩时读数是升还是降、幅度多大） */
  deltaMin = 0;
  deltaMax = 0;
  readonly log: Sample[] = [];
  readonly pipeline = new PressurePipeline({ ...DEFAULT_PARAMS });
  readonly ble = new CivetBle();
  readonly sim = new SimulatedCivet();

  private settings = CIVET_SETTINGS_DEFAULT;
  private readonly detector = new AdaptivePressure();
  private session?: GameSession;
  private learner?: PlayLearner;
  private pendingDelta?: number;
  private interrupted = false;

  get activeSettings() {
    return this.learner?.settings ?? this.settings;
  }
  private useSim = false;
  private lastSampleAt = 0;
  private watchdog = 0;
  private readonly eventListeners = new Set<(e: InputEvent) => void>();
  private readonly statusListeners = new Set<(s: CivetStatus) => void>();
  private readonly sampleListeners = new Set<(s: Sample) => void>();

  constructor(private readonly now: () => number) {
    this.ble.onSample = (t, kpa) => this.handleSample(t, kpa);
    this.ble.onDisconnect = () => {
      this.stopWatchdog();
      this.setStatus('disconnected');
    };
    this.ble.onBattery = (level) => {
      this.battery = level;
    };
    this.sim.onSample = (t, kpa) => this.handleSample(t, kpa);
  }

  get supported(): boolean {
    return webBluetoothSupported();
  }

  get usingSim(): boolean {
    return this.useSim;
  }

  applySettings(s: CivetSettings): void {
    this.settings = s;
    this.resetBaseline();
    this.pipeline.setParams({ alpha: s.alpha, refKpa: s.ref, thetaHi: s.thetaHi, thetaLoRatio: s.thetaLoRatio });
    this.sim.amplitude = s.ref;
    this.ble.setColor(s.color);
  }

  /** 仅正式真机局学习。局内临时参数在正常结算后提交，重开和中断自动回滚。 */
  observePlay(session: GameSession, record: boolean, commit: (settings: CivetSettings) => void) {
    this.resetBaseline();
    this.session = session;
    this.interrupted = false;
    if (record && !this.useSim && this.status === 'connected' && !this.settings.manual && this.settings.personal) {
      this.learner = new PlayLearner(this.settings);
    }
    session.onPause = () => this.interrupt();
    session.onPressHit = hit => {
      const notes = session.judge.notes;
      const i = hit.noteIndex;
      const note = notes[i]!;
      const prev = notes[i - 1];
      const next = notes[i + 1];
      // 只学习能唯一归属的 Tap。500ms 连拍的中心区域仍然可以学习。
      const win = session.judge.windows.ok / 1000;
      if (note.type === 'tap' && (!prev || hit.tSong - prev.t - (prev.d ?? 0) > win) &&
          (!next || next.t - hit.tSong > win)) this.pendingDelta = hit.deltaMs;
    };
    return () => {
      const learned = this.learner?.settings;
      this.session = undefined;
      this.learner = undefined;
      session.onPressHit = session.onPause = undefined;
      this.resetBaseline();
      if (session.result?.completed && learned && learned !== this.settings) {
        this.settings = learned;
        commit(learned);
      }
    };
  }

  get wasInterrupted() { return this.interrupted; }

  private interrupt() {
    this.interrupted = true;
    this.learner = undefined;
    this.resetBaseline();
  }

  // ---------------- 连接管理 ----------------

  async connect(byService = false): Promise<void> {
    this.useSim = false;
    this.sim.stop();
    this.setStatus('connecting');
    try {
      await this.ble.pick(byService);
      await this.ble.connect();
      this.startWatchdog();
      this.setStatus('connected');
    } catch (e) {
      const name = (e as DOMException)?.name;
      if (name === 'NotFoundError') {
        this.setStatus('idle');
        return;
      }
      this.setStatus('disconnected');
      throw e;
    }
  }

  async reconnect(): Promise<void> {
    if (!this.ble.device) return this.connect();
    this.useSim = false;
    this.sim.stop();
    this.setStatus('reconnecting');
    try {
      await this.ble.connect();
      this.startWatchdog();
      this.setStatus('connected');
    } catch (e) {
      this.setStatus('disconnected');
      throw e;
    }
  }

  disconnect(): void {
    this.ble.disconnect();
    this.sim.stop();
    this.useSim = false;
    this.stopWatchdog();
    this.setStatus('idle');
  }

  startSimulated(): void {
    this.ble.disconnect();
    this.useSim = true;
    this.sim.start();
    this.startWatchdog();
    this.setStatus('simulated');
  }

  async tare(): Promise<void> {
    if (this.ble.isConnected) await this.ble.tare();
    this.resetBaseline();
  }

  resetBaseline(): void {
    this.pendingDelta = undefined;
    this.detector.reset();
    this.pipeline.reset();
    this.deltaMin = 0;
    this.deltaMax = 0;
  }

  /** 诊断建议：按当前 Δ 范围判断信号方向与幅度是否正常 */
  diagnose(): string | null {
    if (this.log.length < 20) return null;
    if (!this.useSim && this.status !== 'connected' && this.status !== 'stale') return null;
    if (this.deltaMax < 0.15 && this.deltaMin > -0.15) {
      return '已收到气压数据，暂未检测到明显变化。可用测试谱检查信号。';
    }
    if (this.deltaMax < 0.15 && this.deltaMin <= -0.15) {
      return `收缩时读数在下降（最低 ${this.deltaMin.toFixed(2)} kPa）：设备方向与假设相反，请反馈此现象`;
    }
    return null;
  }

  clearLog(): void {
    this.log.length = 0;
  }

  // ---------------- 事件 ----------------

  onEvent(cb: (e: InputEvent) => void): () => void {
    this.eventListeners.add(cb);
    return () => {
      this.eventListeners.delete(cb);
    };
  }

  onStatus(cb: (s: CivetStatus) => void): () => void {
    this.statusListeners.add(cb);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  onSample(cb: (s: Sample) => void): () => void {
    this.sampleListeners.add(cb);
    return () => {
      this.sampleListeners.delete(cb);
    };
  }

  isDown(): boolean {
    return this.settings.manual ? this.pipeline.isContracted : this.detector.isDown;
  }

  private emit(e: InputEvent): void {
    for (const cb of this.eventListeners) cb(e);
  }

  private setStatus(s: CivetStatus): void {
    if (this.session && s !== this.status) this.interrupt();
    else if (s === 'connected' || s === 'simulated') this.resetBaseline();
    if (this.status === s) return;
    this.status = s;
    for (const cb of this.statusListeners) cb(s);
  }

  private handleSample(tPerf: number, kpa: number): void {
    if (this.session && this.lastSampleAt && (tPerf < this.lastSampleAt || tPerf - this.lastSampleAt > 0.4)) this.interrupt();
    const cfg = this.activeSettings;
    const s = cfg.manual ? this.pipeline.push(tPerf, kpa)
      : this.detector.push(tPerf, kpa, cfg.personal?.threshold ?? INITIAL_KPA,
          (this.session?.judge.activeHold ?? -1) >= 0);
    s.thresholdKpa = cfg.manual ? undefined : cfg.personal?.threshold ?? INITIAL_KPA;
    s.offsetMs = cfg.sensorOffsetMs;
    this.latest = s;
    if (s.deltaKpa < this.deltaMin) this.deltaMin = s.deltaKpa;
    if (s.deltaKpa > this.deltaMax) this.deltaMax = s.deltaKpa;
    this.lastSampleAt = tPerf;
    this.log.push(s);
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);

    if (this.status === 'stale') this.setStatus(this.useSim ? 'simulated' : 'connected');

    if (s.event) {
      const sinceCross = performance.now() / 1000 - s.event.t;
      const tSong = this.now() - Math.max(0, sinceCross) - cfg.sensorOffsetMs / 1000;
      if (s.event.type === 'contract') this.pendingDelta = undefined;
      this.emit({ type: s.event.type === 'contract' ? 'press' : 'release', tSong, p: s.event.p });
      if (s.event.type === 'release' && this.pendingDelta !== undefined) {
        this.learner?.add(this.pendingDelta, this.detector.amplitude);
        this.pendingDelta = undefined;
      }
    }
    for (const cb of this.sampleListeners) cb(s);
  }

  private startWatchdog(): void {
    this.stopWatchdog();
    this.lastSampleAt = performance.now() / 1000;
    this.watchdog = window.setInterval(() => {
      const active = this.status === 'connected' || this.status === 'simulated' || this.status === 'stale';
      if (active && performance.now() / 1000 - this.lastSampleAt > STALE_MS / 1000) this.setStatus('stale');
    }, 250);
  }

  private stopWatchdog(): void {
    if (this.watchdog) window.clearInterval(this.watchdog);
    this.watchdog = 0;
  }
}
