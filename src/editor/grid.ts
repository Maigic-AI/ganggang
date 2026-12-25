export type Snap = 'off' | '1/4' | '1/8';

export const SNAP_OPTIONS: { value: Snap; label: string }[] = [
  { value: 'off', label: '不吸附' },
  { value: '1/4', label: '1/4 拍' },
  { value: '1/8', label: '1/8 拍' },
];

const snapDiv: Record<Snap, number> = { off: 0, '1/4': 1, '1/8': 2 };

/** 把时间吸附到拍格（offset 为谱面 meta.offset） */
export function snapTime(t: number, bpm: number, offset: number, snap: Snap): number {
  if (snap === 'off') return Math.round(t * 1000) / 1000;
  const step = 60 / bpm / snapDiv[snap];
  const rel = t - offset;
  return Math.round((Math.round(rel / step) * step + offset) * 1000) / 1000;
}

/** 返回 [from, to] 内的网格线时间及强度（1 = 拍线，0.5 = 半拍） */
export function gridLines(from: number, to: number, bpm: number, offset: number, snap: Snap): { t: number; strong: boolean }[] {
  if (snap === 'off') return [];
  const step = 60 / bpm / snapDiv[snap];
  const out: { t: number; strong: boolean }[] = [];
  const first = Math.ceil((from - offset) / step);
  const last = Math.floor((to - offset) / step);
  for (let k = first; k <= last; k++) {
    const beatIdx = Math.round((k * step) / (60 / bpm));
    out.push({ t: k * step + offset, strong: Math.abs(k * step - beatIdx * (60 / bpm)) < 1e-6 });
  }
  return out;
}
