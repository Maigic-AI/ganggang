/**
 * DG-LAB 灵猫（Civet Edging Sensor）BLE 协议常量。
 * 依据官方协议文档（CC BY 4.0）：
 * https://github.com/dungeonlab-open/dglab-bluetooth-protocol/blob/main/civet-edging-sensor/README.md
 */
export const CIVET_NAME_PREFIX = '47L124000';

/** 16 位短 UUID 0x180C 展开为 128 位 */
export const uuid16 = (short: number) => `0000${short.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;

export const UUID_MAIN_SERVICE = uuid16(0x180c);
export const UUID_WRITE = uuid16(0x150a);
export const UUID_NOTIFY = uuid16(0x150b);
export const UUID_BATTERY_SERVICE = uuid16(0x180a);
export const UUID_BATTERY = uuid16(0x1500);

export const CMD_REPORT = 0x50;
export const CMD_TARE = 0x66;
export const MSG_PRESSURE = 0xd0;
export const PRESSURE_PACKET_LEN = 17;
/** 气压字段偏移：byte[8..9]，little-endian int16，单位 0.01 kPa */
export const PRESSURE_OFFSET = 8;
export const REPORT_INTERVAL_MS = 100;

export function buildStartReport(color = 0x02): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([CMD_REPORT, color, MSG_PRESSURE, ...new Array(14).fill(0)]);
}

export function buildStopReport(color = 0x02): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([CMD_REPORT, color, 0x00, ...new Array(14).fill(0)]);
}

export function buildTare(): Uint8Array<ArrayBuffer> {
  // 官方：0x66000000000000000000000002 —— 66 + 9×00 + 方向 00 + "0002"
  return Uint8Array.from([CMD_TARE, ...new Array(9).fill(0), 0x00, 0x00, 0x02]);
}
