/**
 * 小工具版：容器禁止 fetch / XMLHttpRequest，包内文件无法按字节读取，
 * 因此由构建脚本把内置音频以 data URL 形式内联进包内脚本，运行时在内存中还原为 Blob。
 * 音频只解码一次并复用。
 */
import dataUrl from 'virtual:minitool-audio';

const MIME = 'audio/mpeg';
let cached: Promise<Blob> | null = null;

function decode(): Blob {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: MIME });
}

export async function loadBuiltinAudio(_path: string): Promise<Blob> {
  if (!cached) cached = Promise.resolve().then(decode);
  return cached;
}
