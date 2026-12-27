/// <reference types="vite/client" />
/** 小工具构建脚本（scripts/build-minitool.mjs）注入：内联内置音频的 data URL */
declare module 'virtual:minitool-audio' {
  const dataUrl: Record<string, string>;
  export default dataUrl;
}
