import type { Chart, SongEntry } from '../core/types';
import christmasChartJson from './christmasChart.json';

/**
 * 默认内置圣诞曲《铃儿响叮当 · Jingle Bells》
 * - 旋律：James Lord Pierpont《Jingle Bells》（1857 年发表，已进入公有领域）
 * - 音频：本项目用 scripts/make-christmas-song.mjs 自行合成的原创录音，无第三方录音版权
 * - 谱面：与音频由同一份旋律数据生成（src/content/christmasChart.json），天然对齐
 *
 * 音频放在站点自己的 /audio/ 下（audioUrl 是相对 BASE_URL 的路径），
 * 作为默认内置歌曲直接出现在选歌列表里；不依赖第三方站点。
 */
export const CHRISTMAS_ID = 'christmas';
export const CHRISTMAS_AUDIO_PATH = 'audio/jingle-bells.mp3';
export const CHRISTMAS_CREDIT = '旋律：James Lord Pierpont《Jingle Bells》（1857，公有领域）· 音频：GangGang 自行合成';

const chart = christmasChartJson as unknown as Chart;

export const CHRISTMAS_SONG: SongEntry = {
  id: CHRISTMAS_ID,
  meta: chart.meta,
  chart,
  builtin: true,
  audioUrl: CHRISTMAS_AUDIO_PATH,
  createdAt: 0,
};
