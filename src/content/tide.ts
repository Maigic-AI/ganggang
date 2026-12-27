import { parseChart } from '../core/chart';
import type { SongEntry } from '../core/types';
import tide from './tideChart.json';

const chart = parseChart(tide);
export const TIDE_SECONDS = 114;
export const TIDE_SONG: SongEntry = {
  id: 'tide',
  meta: chart.meta,
  chart,
  builtin: true,
  audioUrl: 'audio/tide.mp3',
  createdAt: 0,
};

/** 跟随歌曲时间，暂停或恢复时不再启动独立计时器。 */
export function tideCue(t: number): string {
  if (t < 0) return '';
  for (const n of chart.notes) {
    const until = n.t - t;
    if (until > 0) {
      const action = n.type === 'tap' ? '短按' : '长按';
      if (until <= 1.5) return '准备' + action;
      return '放松 · ' + Math.ceil(until) + ' 秒后' + action;
    }
    if (n.type === 'hold' && t < n.t + n.d!) return '保持 · 自然呼吸';
    if (n.type === 'tap' && t < n.t + 0.4) return '轻按即松';
  }
  return '放松 · 练习结束';
}
