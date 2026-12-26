/**
 * 加载随站点分发的内置音频（public/ 下的静态文件）。
 * 网页版直接 fetch；小工具容器禁止网页网络请求，构建期切换为 builtinAudio.xhs.ts。
 */
export async function loadBuiltinAudio(path: string): Promise<Blob> {
  const res = await fetch(`${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`);
  if (!res.ok) throw new Error(`音频加载失败：HTTP ${res.status}`);
  return res.blob();
}
