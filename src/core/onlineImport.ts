import type { Chart } from './types';

/** 在线链接导入的输入（都是用户粘贴的文本） */
export interface OnlineImportInput {
  audioUrl: string;
  /** 可选：谱面 JSON 的直链；留空则生成一份占位谱面 */
  chartUrl?: string;
  /** 可选：没有谱面链接时用作曲名 */
  title?: string;
}

/**
 * 把用户输入的链接解析成 http(s) URL（相对路径按当前页面解析）。
 * 不合法 / 非 http(s) 协议时抛出可读错误。
 */
export function resolveImportUrl(raw: string, label: string, base?: string): URL {
  const text = raw.trim();
  if (!text) throw new Error(`${label}不能为空`);
  let url: URL;
  try {
    url = new URL(text, base ?? (typeof document !== 'undefined' ? document.baseURI : 'http://localhost/'));
  } catch {
    throw new Error(`${label}格式不正确`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`${label}只支持 http / https 链接`);
  return url;
}

/** 把文件名（或 URL 末段）变成曲名：去扩展名、尝试解码 URL 转义 */
export function titleFromFileName(fileName: string): string {
  let name = fileName;
  try {
    name = decodeURIComponent(fileName);
  } catch {
    /* 保留原始文件名 */
  }
  return name.replace(/\.[^.]+$/, '').trim() || '在线导入歌曲';
}

/** 从 URL 末段猜一个曲名（去掉扩展名） */
export function titleFromUrl(url: URL): string {
  return titleFromFileName(url.pathname.split('/').filter(Boolean).pop() ?? '');
}

/**
 * 没有谱面链接时使用的占位谱面：只放 1 个占位 tap。
 * 导入后用户点「打谱」→「清空全部音符」→「跟拍录入」即可边听边录。
 */
export function makePlaceholderChart(title: string, audioFileName?: string): Chart {
  return {
    format: 'gangchart',
    version: 1,
    meta: {
      title: title.trim() || '在线导入歌曲',
      artist: '在线导入',
      bpm: 120,
      offset: 0,
      ...(audioFileName ? { audio: audioFileName } : {}),
    },
    notes: [{ t: 1, type: 'tap' }],
  };
}

/** 把 fetch / decode 抛出的错误翻译成用户能看懂的提示 */
export function onlineImportErrorMessage(e: unknown): string {
  if (e instanceof DOMException && e.name === 'AbortError') return '下载超时，请检查链接后重试';
  if (e instanceof TypeError) return '无法下载：链接无法访问，或对方网站不允许跨域（CORS）';
  if (e instanceof Error) return e.message;
  return String(e);
}
