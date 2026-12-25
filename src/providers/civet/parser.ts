import { MSG_PRESSURE, PRESSURE_OFFSET, PRESSURE_PACKET_LEN } from './protocol';

/** 解析 0xD0 气压通知包；非气压包或长度不足返回 null */
export function parsePressurePacket(view: DataView): number | null {
  if (view.byteLength < PRESSURE_PACKET_LEN) return null;
  if (view.getUint8(0) !== MSG_PRESSURE) return null;
  return view.getInt16(PRESSURE_OFFSET, true) / 100;
}

/** 构造一个 0xD0 包（测试与模拟设备用） */
export function buildPressurePacket(kpa: number, color = 0x02): DataView {
  const buf = new ArrayBuffer(PRESSURE_PACKET_LEN);
  const view = new DataView(buf);
  view.setUint8(0, MSG_PRESSURE);
  view.setUint8(1, color);
  view.setInt16(PRESSURE_OFFSET, Math.round(kpa * 100), true);
  return view;
}
