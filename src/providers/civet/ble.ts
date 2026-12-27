import { parsePressurePacket } from './parser';
import {
  buildStartReport,
  buildStopReport,
  buildTare,
  CIVET_NAME_PREFIX,
  UUID_BATTERY,
  UUID_BATTERY_SERVICE,
  UUID_MAIN_SERVICE,
  UUID_NOTIFY,
  UUID_WRITE,
} from './protocol';

export function webBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator && !!navigator.bluetooth;
}

/**
 * 灵猫 BLE 直连（Web Bluetooth，仅 Chromium 系）。
 * 通知回调第一行就取 performance.now()，作为后续所有延迟分析的时间戳。
 */
export class CivetBle {
  device: BluetoothDevice | null = null;
  onSample: ((tPerf: number, kpa: number) => void) | null = null;
  onDisconnect: (() => void) | null = null;
  onBattery: ((level: number) => void) | null = null;

  private writeChar: BluetoothRemoteGATTCharacteristic | null = null;
  private notifyChar: BluetoothRemoteGATTCharacteristic | null = null;
  private batteryChar: BluetoothRemoteGATTCharacteristic | null = null;
  private batteryTimer = 0;
  private color = 0x02;

  get isConnected(): boolean {
    return !!this.device?.gatt?.connected;
  }

  /** 弹出浏览器设备选择器（必须在用户手势内调用） */
  async pick(byService = false): Promise<void> {
    if (!webBluetoothSupported()) throw new Error('当前浏览器不支持 Web Bluetooth，请使用 Chrome / Edge');
    const request = navigator.bluetooth.requestDevice({
      filters: byService ? [{ services: [UUID_MAIN_SERVICE] }] : [{ namePrefix: CIVET_NAME_PREFIX }],
      optionalServices: [UUID_MAIN_SERVICE, UUID_BATTERY_SERVICE],
    });
    this.device = await request;
    this.device.addEventListener('gattserverdisconnected', this.onGattDisconnected);
  }

  async connect(): Promise<void> {
    if (!this.device) throw new Error('尚未选择设备');
    if (!this.device.gatt?.connected) {
      await this.device.gatt!.connect();
    }
    const gatt = this.device.gatt!;
    const service = await gatt.getPrimaryService(UUID_MAIN_SERVICE);
    this.writeChar = await service.getCharacteristic(UUID_WRITE);
    this.notifyChar = await service.getCharacteristic(UUID_NOTIFY);
    try {
      const batteryService = await gatt.getPrimaryService(UUID_BATTERY_SERVICE);
      this.batteryChar = await batteryService.getCharacteristic(UUID_BATTERY);
    } catch {
      this.batteryChar = null;
    }

    this.notifyChar.removeEventListener('characteristicvaluechanged', this.onValue);
    this.notifyChar.addEventListener('characteristicvaluechanged', this.onValue);
    await this.notifyChar.startNotifications();
    await this.write(buildStartReport(this.color));

    await this.readBattery();
    window.clearInterval(this.batteryTimer);
    this.batteryTimer = window.setInterval(() => void this.readBattery(), 60_000);
  }

  disconnect(): void {
    window.clearInterval(this.batteryTimer);
    this.batteryTimer = 0;
    if (this.device?.gatt?.connected) {
      void this.stopReport().catch(() => undefined);
      this.device.gatt.disconnect();
    }
  }

  private async write(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    if (!this.writeChar || !this.isConnected) throw new Error('设备未连接');
    // 文档标注该特征为 Write（带响应）；按实际属性选择，避免固件拒绝无响应写
    if (this.writeChar.properties?.writeWithoutResponse) await this.writeChar.writeValueWithoutResponse(bytes);
    else await this.writeChar.writeValueWithResponse(bytes);
  }

  async stopReport(): Promise<void> {
    await this.write(buildStopReport(this.color));
  }

  async tare(): Promise<void> {
    await this.write(buildTare());
  }

  async readBattery(): Promise<void> {
    if (!this.batteryChar || !this.isConnected) return;
    try {
      const value = await this.batteryChar.readValue();
      this.onBattery?.(value.getUint8(0));
    } catch {
      /* 电量读取失败不影响主流程 */
    }
  }

  setColor(color: number): void {
    this.color = color;
  }

  forget(): void {
    this.disconnect();
    if (this.device) {
      this.device.removeEventListener('gattserverdisconnected', this.onGattDisconnected);
      void this.device.forget?.().catch(() => undefined);
    }
    this.device = null;
    this.writeChar = null;
    this.notifyChar = null;
    this.batteryChar = null;
  }

  private onValue = (ev: Event): void => {
    const tPerf = performance.now() / 1000;
    const value = (ev.target as BluetoothRemoteGATTCharacteristic).value;
    if (!value) return;
    const kpa = parsePressurePacket(value);
    if (kpa === null) return;
    this.onSample?.(tPerf, kpa);
  };

  private onGattDisconnected = (): void => {
    window.clearInterval(this.batteryTimer);
    this.batteryTimer = 0;
    this.onDisconnect?.();
  };
}
