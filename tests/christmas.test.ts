import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChart } from '../src/core/chart';
import { CHRISTMAS_ID, CHRISTMAS_SONG } from '../src/content/christmas';

const chartUrl = new URL('../public/audio/jingle-bells.gangchart.json', import.meta.url);
const audioUrl = new URL('../public/audio/jingle-bells.mp3', import.meta.url);

describe('默认圣诞曲 · Jingle Bells', () => {
  it('是默认内置歌曲：直接出现在选歌列表，音频走站内静态地址', () => {
    expect(CHRISTMAS_SONG.id).toBe(CHRISTMAS_ID);
    expect(CHRISTMAS_SONG.builtin).toBe(true);
    expect(CHRISTMAS_SONG.audioUrl).toBe('audio/jingle-bells.mp3');
    expect(CHRISTMAS_SONG.chart.notes).toHaveLength(50);
    expect(CHRISTMAS_SONG.meta.title).toContain('Jingle Bells');
  });

  it('随仓库提交的谱面合法（API 校验通过）', () => {
    const chart = parseChart(JSON.parse(fs.readFileSync(chartUrl, 'utf8')));
    expect(chart.meta.title).toContain('Jingle Bells');
    expect(chart.meta.bpm).toBe(120);
    expect(chart.notes.length).toBeGreaterThan(30);
    expect(chart.notes.some((n) => n.type === 'hold')).toBe(true);
  });

  it('所有音符都落在音频时长之内', () => {
    const chart = parseChart(JSON.parse(fs.readFileSync(chartUrl, 'utf8')));
    const last = chart.notes[chart.notes.length - 1]!;
    const end = last.t + (last.type === 'hold' ? (last.d ?? 0) : 0);
    expect(end).toBeLessThan(34.8); // ffprobe: 34.8s
    expect(last.t).toBeGreaterThan(30);
  });

  it('音频文件已随仓库生成（MP3，体积合理）', () => {
    const stat = fs.statSync(audioUrl);
    expect(stat.size).toBeGreaterThan(100 * 1024);
    const head = fs.readFileSync(audioUrl).subarray(0, 3);
    // ID3 标签或 MPEG 帧同步字（0xFF 0xEx/0xFx）
    const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
    const isFrame = head[0] === 0xff && (head[1]! & 0xe0) === 0xe0;
    expect(isId3 || isFrame).toBe(true);
  });
});
