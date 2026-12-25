export interface BeatInfo {
  /** 连续拍序号（可为负：歌曲偏移之前） */
  beat: number;
  /** 0..1，拍点瞬间为 0 */
  phase: number;
  /** 1 → 0 衰减，拍点瞬间为 1 */
  pulse: number;
  /** 小节内第几拍 */
  inBar: number;
  downbeat: boolean;
}

export function beatAt(t: number, bpm: number, offset: number, beatsPerBar: number): BeatInfo {
  const b = bpm > 0 ? bpm : 120;
  const beat = (t - offset) * (b / 60);
  const phase = beat - Math.floor(beat);
  const pulse = Math.pow(1 - phase, 3);
  const inBar = ((Math.floor(beat) % beatsPerBar) + beatsPerBar) % beatsPerBar;
  return { beat, phase, pulse, inBar, downbeat: inBar === 0 };
}

/** [from, to] 秒内的所有拍点时间 */
export function beatTimes(from: number, to: number, bpm: number, offset: number): number[] {
  if (bpm <= 0 || to <= from) return [];
  const perBeat = 60 / bpm;
  const first = Math.ceil((from - offset) / perBeat - 1e-6);
  const last = Math.floor((to - offset) / perBeat + 1e-6);
  const out: number[] = [];
  for (let k = first; k <= last; k++) out.push(offset + k * perBeat);
  return out;
}
