import { openEditor } from './editor/editor';
import { KeyboardProvider } from './providers/keyboard';
import { applyTheme } from './render/theme';
import { pixelNight } from './render/themes/pixelNight';
import { supportsFlexGap } from './ui/dom';
import { App } from './ui/app';

applyTheme(pixelNight);

const root = document.getElementById('app');
if (!root) throw new Error('缺少 #app 根节点');

// Chrome 61 基线用 margin 排间距；只有实测 Flex gap 生效才切换到 gap（见 styles/screens.css）
if (supportsFlexGap()) document.documentElement.classList.add('supports-flex-gap');

const app = new App(root, new KeyboardProvider(() => app.songTimeNow()), { variant: 'main', openEditor });
// 首屏由 setScreen 整体替换；这里只需处理启动失败：保留静态首屏并给出可读提示
void app.init().catch((e: unknown) => {
  const status = document.getElementById('boot-status');
  if (status) {
    status.setAttribute('aria-busy', 'false');
    status.textContent = `启动失败：${(e as Error)?.message ?? String(e)}。请退出后重新打开；若反复出现，请到电脑浏览器打开网页版。`;
  }
});

if (import.meta.env.DEV) {
  (window as unknown as { __ganggang: App }).__ganggang = app;
}
