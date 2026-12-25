import type { CivetSettings } from '../../core/types';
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
 * 事件时间 = 到达时歌曲时间 − (现在 − 插值穿越时刻) − 标定延迟补偿。
 */
export class CivetProvider implements InputProvider {
  readonly label = '灵猫传感器';
  /** 事件比动作晚到：防抖驻留 200ms + 采样 100ms + 余量 */
  readonly lateGraceSec = 0.6;
  status: CivetStatus = webBluetoothSupported() ? 'idle' : 'unsupported';
  battery: number | null = null;
  latest: Sample | null = null;
  readonly log: Sample[] = [];
  readonly pipeline = new PressurePipeline({ ...DEFAULT_PARAMS });
  readonly ble = new CivetBle();
  readonly sim = new SimulatedCivet();

  private sensorOffsetSec = 0;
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
    this.pipeline.setParams({ alpha: s.alpha, refKpa: s.ref, thetaHi: s.thetaHi, thetaLoRatio: s.thetaLoRatio });
    this.sim.amplitude = s.ref;
    this.sensorOffsetSec = s.sensorOffsetMs / 1000;
    this.ble.setColor(s.color);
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
    this.pipeline.reset();
  }

  resetBaseline(): void {
    this.pipeline.reset();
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
    return this.pipeline.isContracted;
  }

  private emit(e: InputEvent): void {
    for (const cb of this.eventListeners) cb(e);
  }

  private setStatus(s: CivetStatus): void {
    if (this.status === s) return;
    this.status = s;
    for (const cb of this.statusListeners) cb(s);
  }

  private handleSample(tPerf: number, kpa: number): void {
    const s = this.pipeline.push(tPerf, kpa);
    this.latest = s;
    this.lastSampleAt = tPerf;
    this.log.push(s);
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);

    if (this.status === 'stale') this.setStatus(this.useSim ? 'simulated' : 'connected');

    if (s.event) {
      const sinceCross = performance.now() / 1000 - s.event.t;
      const tSong = this.now() - Math.max(0, sinceCross) - this.sensorOffsetSec;
      this.emit({ type: s.event.type === 'contract' ? 'press' : 'release', tSong, p: s.event.p });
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
