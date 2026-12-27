import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChart } from '../src/core/chart';
import { TIDE_SECONDS, TIDE_SONG, tideCue } from '../src/content/tide';

const { notes } = TIDE_SONG.chart;
describe('潮汐小憩', () => {
  it('内置曲与导出的谱面一致，动作对齐主拍', () => {
    const exported = JSON.parse(fs.readFileSync(new URL('../public/audio/tide.gangchart.json', import.meta.url), 'utf8'));
    expect(parseChart(exported)).toEqual(TIDE_SONG.chart);
    expect(TIDE_SONG.audioUrl).toBe('audio/' + exported.meta.audio);
    expect(TIDE_SONG.builtin).toBe(true);
    expect(fs.statSync(new URL('../public/audio/tide.mp3', import.meta.url)).size).toBeGreaterThan(700000);
    const beat = 60 / TIDE_SONG.meta.bpm;
    for (const note of notes) {
      expect(note.t % (beat * 4)).toBe(0);
      expect((note.d ?? 0) % beat).toBe(0);
    }
  });
  it('8 个长按分开，尾段短按不连打，保留结束放松时间', () => {
    expect(notes).toHaveLength(12);
    expect(notes[0]!.t).toBe(6);
    notes.forEach((n, i) => {
      const next = notes[i + 1]?.t ?? TIDE_SECONDS;
      if (i < 8) {
        expect(n.type).toBe('hold');
        expect([2.25, 3]).toContain(n.d);
        expect(next - n.t - n.d!).toBeGreaterThanOrEqual(9);
      } else {
        expect(n.type).toBe('tap');
        expect(next - n.t).toBe(3);
      }
    });
  });
  it('提示跟随乐曲时间，长按尾部立即切回放松', () => {
    expect(tideCue(-1)).toBe('');
    for (const note of notes) {
      expect(tideCue(note.t - 1)).toContain('准备');
      if (note.d) {
        expect(tideCue(note.t + note.d - 0.01)).toContain('自然呼吸');
        expect(tideCue(note.t + note.d)).toContain('放松');
      } else expect(tideCue(note.t)).toBe('轻按即松');
    }
    expect(tideCue(113)).toContain('结束');
  });
});
