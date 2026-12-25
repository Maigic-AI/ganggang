import { openEditor } from '../editor/editor';
import { CivetProvider } from '../providers/civet/civetProvider';
import { Backdrop } from '../render/backdrop';
import { applyTheme } from '../render/theme';
import { pixelNight } from '../render/themes/pixelNight';
import { App } from '../ui/app';
import { renderDevicePanel } from '../ui/devicePanel';
import { h } from '../ui/dom';
import { siteFooter } from '../ui/screens';

applyTheme(pixelNight);

const rootEl = document.getElementById('app');
if (!rootEl) throw new Error('缺少 #app 根节点');
const root: HTMLElement = rootEl;

const GATE_KEY = 'gg_adult_ok';

function renderGate(): void {
  const gateBackdrop = new Backdrop(pixelNight);
  gateBackdrop.mount(document.body);
  const enter = h(
    'button',
    {
      class: 'primary',
      onclick: () => {
        localStorage.setItem(GATE_KEY, '1');
        gateBackdrop.unmount();
        boot();
      },
    },
    '我已年满 18 周岁，了解上述风险，进入',
  );
  const back = h('button', { class: 'ghost', onclick: () => (location.href = '/') }, '返回普通版');
  root.replaceChildren(
    h(
      'div',
      { class: 'screen center' },
      h(
        'div',
        { class: 'panel gate' },
        h('h1', {}, '灵猫增强模式'),
        h('div', { class: 'hint' }, '本页面通过浏览器蓝牙直接读取 DG-LAB 灵猫（Civet）气压传感器的实时数据，用于驱动游戏判定。'),
        h(
          'div',
          { class: 'warn' },
          h('strong', {}, '仅面向成年人。'),
          h('br'),
          '灵猫是情趣用品，不是医疗设备：其气压读数不代表盆底肌力量或任何医学指标。禁忌人群（肛肠疾病患者、孕妇、心脏病患者等）请勿使用。游戏不会以更大压力或更长时间为奖励，感到不适请立即停止并退出。',
          h('br'),
          h('a', { href: 'https://github.com/dungeonlab-open/dglab-bluetooth-protocol/blob/main/safety-notices/civet.md', target: '_blank', rel: 'noreferrer' }, '查看 DG-LAB 官方安全须知'),
        ),
        h('div', { class: 'hint', style: 'margin-bottom:16px' }, '本页面非 DG-LAB 官方产品，仅作设备兼容说明。所有数据仅在本机浏览器内处理，不会上传。'),
        h('div', { class: 'inline', style: 'justify-content:center' }, enter, back),
      ),
      siteFooter(),
    ),
  );
}

function boot(): void {
  let app: App;
  const provider = new CivetProvider(() => app.songTimeNow());
  let panel: HTMLElement | null = null;

  app = new App(root, provider, {
    variant: 'civet',
    openEditor,
    renderDevicePanel: () => (panel ??= renderDevicePanel(app, provider)),
    windowsFor: (s) => s.civet.windowsMs,
    denyPlay: () =>
      provider.status === 'connected' || provider.status === 'simulated' || provider.status === 'stale'
        ? null
        : '灵猫未连接：请先在首页连接设备，或开启「模拟设备」后再开始游戏',
  });

  provider.onStatus((s) => {
    if (app.screen === 'play' && (s === 'stale' || s === 'disconnected')) {
      app.requestPause(s === 'stale' ? '传感器信号中断' : '传感器已断开');
    }
  });

  void app.init().then(() => provider.applySettings(app.settings.civet));

  if (import.meta.env.DEV) {
    (window as unknown as { __ganggang: App; __civet: CivetProvider }).__ganggang = app;
    (window as unknown as { __civet: CivetProvider }).__civet = provider;
  }
}

if (localStorage.getItem(GATE_KEY)) boot();
else renderGate();
