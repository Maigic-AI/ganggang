import { describe, expect, it } from 'vitest';
import { parseChart } from '../src/core/chart';
import {
  makePlaceholderChart,
  onlineImportErrorMessage,
  resolveImportUrl,
  titleFromFileName,
  titleFromUrl,
} from '../src/core/onlineImport';

describe('resolveImportUrl · 链接校验', () => {
  it('接受 http(s) 与基于当前页面的相对路径', () => {
    expect(resolveImportUrl('https://example.com/a.mp3', '音频链接', 'https://site.test/').href).toBe('https://example.com/a.mp3');
    expect(resolveImportUrl('audio/jingle-bells.mp3', '音频链接', 'http://localhost:5173/').href).toBe(
      'http://localhost:5173/audio/jingle-bells.mp3',
    );
    expect(resolveImportUrl('/audio/jingle-bells.mp3', '音频链接', 'http://localhost:5173/select').href).toBe(
      'http://localhost:5173/audio/jingle-bells.mp3',
    );
  });

  it('拒绝空值与非 http(s) 协议', () => {
    expect(() => resolveImportUrl('   ', '音频链接', 'http://localhost:5173/')).toThrow('音频链接不能为空');
    expect(() => resolveImportUrl('javascript:alert(1)', '音频链接', 'http://localhost:5173/')).toThrow('只支持 http / https');
    expect(() => resolveImportUrl('file:///C:/song.mp3', '音频链接', 'http://localhost:5173/')).toThrow('只支持 http / https');
    expect(() => resolveImportUrl('ftp://example.com/x.mp3', '音频链接', 'http://localhost:5173/')).toThrow('只支持 http / https');
  });
});

describe('titleFromUrl · 由链接猜曲名', () => {
  it('取末段并去掉扩展名', () => {
    expect(titleFromUrl(new URL('https://example.com/a/b/My%20Song.mp3'))).toBe('My Song');
    expect(titleFromUrl(new URL('https://example.com/'))).toBe('在线导入歌曲');
  });
});

describe('titleFromFileName · 本地音频文件名变曲名', () => {
  it('去掉扩展名，保留文件名里的空格与中文', () => {
    expect(titleFromFileName('我的圣诞歌.mp3')).toBe('我的圣诞歌');
    expect(titleFromFileName('My Song (live).ogg')).toBe('My Song (live)');
    expect(titleFromFileName('%E5%9C%A3%E8%AF%9E.wav')).toBe('圣诞');
    expect(titleFromFileName('.mp3')).toBe('在线导入歌曲');
  });
});

describe('makePlaceholderChart · 无谱面链接时的占位谱面', () => {
  it('能通过谱面校验，只含 1 个占位 tap', () => {
    const chart = makePlaceholderChart('我的歌', 'song.mp3');
    expect(chart.meta.title).toBe('我的歌');
    expect(chart.meta.audio).toBe('song.mp3');
    expect(chart.meta.bpm).toBe(120);
    expect(chart.notes).toEqual([{ t: 1, type: 'tap' }]);
    expect(() => parseChart(JSON.parse(JSON.stringify(chart)))).not.toThrow();
  });

  it('空标题回退为默认名字', () => {
    expect(makePlaceholderChart('  ').meta.title).toBe('在线导入歌曲');
  });
});

describe('onlineImportErrorMessage · 错误提示', () => {
  it('把 CORS / 网络失败的 TypeError 翻译成可读提示', () => {
    expect(onlineImportErrorMessage(new TypeError('Failed to fetch'))).toContain('CORS');
  });
  it('超时提示', () => {
    expect(onlineImportErrorMessage(new DOMException('aborted', 'AbortError'))).toContain('超时');
  });
  it('其它 Error 保留原 message', () => {
    expect(onlineImportErrorMessage(new Error('音频下载失败：HTTP 404'))).toBe('音频下载失败：HTTP 404');
  });
});
