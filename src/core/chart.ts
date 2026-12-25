import type { Chart, ChartMeta, Note } from './types';

export const CHART_FORMAT = 'gangchart';
export const CHART_VERSION = 1;
export const MIN_HOLD = 0.2;
export const MIN_GAP = 0.15;

export class ChartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChartError';
  }
}

export function emptyCounts() {
  return { perfect: 0, great: 0, ok: 0, miss: 0 };
}

export function makeChart(meta: ChartMeta, notes: Note[]): Chart {
  return {
    format: CHART_FORMAT,
    version: CHART_VERSION,
    meta: { ...meta, bpm: meta.bpm || 120 },
    notes: normalizeNotes(notes),
  };
}

export function normalizeNotes(notes: Note[]): Note[] {
  return notes
    .map((n) => {
      const out: Note = { t: Math.round(n.t * 1000) / 1000, type: n.type };
      if (n.type === 'hold') out.d = Math.round((n.d ?? MIN_HOLD) * 1000) / 1000;
      return out;
    })
    .sort((a, b) => a.t - b.t);
}

/** 校验并返回规范化后的谱面；失败抛出带可读信息的 ChartError */
export function parseChart(raw: unknown): Chart {
  if (!raw || typeof raw !== 'object') throw new ChartError('谱面必须是一个 JSON 对象');
  const obj = raw as Record<string, unknown>;
  if (obj.format !== CHART_FORMAT) throw new ChartError(`format 必须为 "${CHART_FORMAT}"`);
  if (obj.version !== CHART_VERSION) throw new ChartError(`仅支持 version ${CHART_VERSION}`);

  const meta = (obj.meta ?? {}) as Partial<ChartMeta>;
  if (typeof meta.title !== 'string' || !meta.title.trim()) throw new ChartError('meta.title 不能为空');
  if (typeof meta.bpm !== 'number' || !(meta.bpm > 0)) throw new ChartError('meta.bpm 必须是正数');

  const rawNotes = obj.notes;
  if (!Array.isArray(rawNotes) || rawNotes.length === 0) throw new ChartError('notes 不能为空');
  const notes: Note[] = [];
  rawNotes.forEach((rn, i) => {
    const n = rn as Record<string, unknown>;
    if (typeof n?.t !== 'number' || !Number.isFinite(n.t) || n.t < 0) {
      throw new ChartError(`notes[${i}].t 必须是非负数`);
    }
    if (n.type !== 'tap' && n.type !== 'hold') throw new ChartError(`notes[${i}].type 必须是 tap 或 hold`);
    if (n.type === 'hold') {
      const d = n.d;
      if (typeof d !== 'number' || !Number.isFinite(d)) throw new ChartError(`notes[${i}].d 必须是数字`);
      if (d < MIN_HOLD) throw new ChartError(`notes[${i}] 的 hold 时长不能小于 ${MIN_HOLD}s`);
    }
    notes.push(n.type === 'hold' ? { t: n.t, type: 'hold', d: n.d as number } : { t: n.t, type: 'tap' });
  });

  const chart: Chart = {
    format: CHART_FORMAT,
    version: CHART_VERSION,
    meta: {
      title: meta.title.trim(),
      artist: typeof meta.artist === 'string' ? meta.artist : '',
      charter: typeof meta.charter === 'string' ? meta.charter : undefined,
      bpm: meta.bpm,
      offset: typeof meta.offset === 'number' ? meta.offset : 0,
      audio: typeof meta.audio === 'string' ? meta.audio : undefined,
    },
    notes: normalizeNotes(notes),
  };

  const overlap = findOverlap(chart.notes);
  if (overlap) {
    throw new ChartError(`notes[${overlap}] 与前一个音符间隔不足 ${MIN_GAP}s（hold 结束前不能有下一个音符）`);
  }
  return chart;
}

export function findOverlap(notes: Note[]): number | null {
  for (let i = 1; i < notes.length; i++) {
    const prev = notes[i - 1]!;
    const prevEnd = prev.t + (prev.type === 'hold' ? (prev.d ?? 0) : 0);
    if (notes[i]!.t < prevEnd + MIN_GAP - 1e-6) return i;
  }
  return null;
}

/** 最后一个音符结束的时间 */
export function chartDuration(chart: Chart): number {
  const last = chart.notes[chart.notes.length - 1];
  if (!last) return 0;
  return last.t + (last.type === 'hold' ? (last.d ?? 0) : 0);
}

export function countUnits(notes: Note[]): number {
  return notes.reduce((n, note) => n + (note.type === 'hold' ? 2 : 1), 0);
}

export function serializeChart(chart: Chart): string {
  return JSON.stringify(chart, null, 2);
}

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 根据文件名猜一个安全的谱面文件名 */
export function chartFileName(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || 'chart';
  return `${safe}.gangchart.json`;
}
