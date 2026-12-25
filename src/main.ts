import { openEditor } from './editor/editor';
import { KeyboardProvider } from './providers/keyboard';
import { applyTheme } from './render/theme';
import { pixelNight } from './render/themes/pixelNight';
import { App } from './ui/app';

applyTheme(pixelNight);

const root = document.getElementById('app');
if (!root) throw new Error('缺少 #app 根节点');

const app = new App(root, new KeyboardProvider(() => app.songTimeNow()), { variant: 'main', openEditor });
void app.init();

if (import.meta.env.DEV) {
  (window as unknown as { __ganggang: App }).__ganggang = app;
}
