import { makePlaceholderChart, onlineImportErrorMessage, resolveImportUrl, titleFromUrl, type OnlineImportInput } from '../core/onlineImport';
import type { Chart, SongEntry } from '../core/types';
import { parseChart } from '../core/chart';
import * as db from '../storage/db';
import { toast } from '../ui/dom';
import type { App } from '../ui/app';

/**
 * 从在线链接导入歌曲（网页版）：fetch 音频（+可选谱面 JSON）→ 解码校验 → 存入本地存储。
 * 全程显示加载遮罩（可取消）；链接需要允许跨域（CORS）。
 */
export async function importFromUrls(app: App, input: OnlineImportInput): Promise<void> {
  if (app.isLoading) return;
  let audioUrl: URL;
  let chartUrl: URL | null = null;
  try {
    audioUrl = resolveImportUrl(input.audioUrl, '音频链接');
    if (input.chartUrl?.trim()) chartUrl = resolveImportUrl(input.chartUrl, '谱面链接');
  } catch (e) {
    toast((e as Error).message);
    return;
  }
  const task = app.beginLoading('正在导入在线歌曲', '正在下载音频…');
  if (!task) return;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 60_000);
  try {
    const audioRes = await fetch(audioUrl.href, { mode: 'cors', credentials: 'omit', signal: controller.signal });
    if (!audioRes.ok) throw new Error(`音频下载失败：HTTP ${audioRes.status}`);
    const contentType = (audioRes.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const typedAudio =
      contentType.startsWith('audio/') || contentType === 'application/octet-stream' || contentType === 'video/ogg';
    if (!typedAudio && /html|json|^text\//.test(contentType || '')) {
      throw new Error(`链接返回的不是音频（Content-Type: ${contentType}），请填写音频文件的直链，而不是网页地址`);
    }
    const blob = await audioRes.blob();
    if (!blob.size) throw new Error('音频链接返回了空内容');
    if (blob.size > 80 * 1024 * 1024) throw new Error('音频文件超过 80MB，请换一个小一点的版本');
    if (task.cancelled) return;
    task.setDetail('正在解码并校验音频…');
    const buffer = await app.audio.decode(blob);
    if (task.cancelled) return;
    let chart: Chart;
    if (chartUrl) {
      task.setDetail('正在下载谱面…');
      const chartRes = await fetch(chartUrl.href, { mode: 'cors', credentials: 'omit', signal: controller.signal });
      if (!chartRes.ok) throw new Error(`谱面下载失败：HTTP ${chartRes.status}`);
      const text = await chartRes.text();
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new Error('谱面链接返回的不是合法的 JSON');
      }
      chart = parseChart(raw);
    } else {
      const title = input.title?.trim() || titleFromUrl(audioUrl);
      const fileName = audioUrl.pathname.split('/').filter(Boolean).pop();
      chart = makePlaceholderChart(title, fileName);
    }
    if (task.cancelled) return;
    const entry: SongEntry = { id: db.newSongId(), meta: chart.meta, chart, audio: blob, createdAt: Date.now() };
    await db.saveSong(entry);
    app.cacheDecoded(entry.id, buffer);
    app.endLoading(task);
    toast(chartUrl ? `已导入：${chart.meta.title}` : `已导入：${chart.meta.title}（占位谱面，可在「打谱」中编辑）`, 3600);
    await app.showSelect();
  } catch (e) {
    app.endLoading(task);
    if (!task.cancelled) toast(onlineImportErrorMessage(e), 4000);
  } finally {
    window.clearTimeout(timer);
  }
}
