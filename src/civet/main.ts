import { openEditor } from '../editor/editor';
import { CIVET_SETTINGS_DEFAULT } from '../core/types';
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
  let adjustments = 0;

  app = new App(root, provider, {
    variant: 'civet',
    observePlay: (session, record) => {
      adjustments = 0;
      const before = app.settings.civet?.personal?.updates ?? 0;
      return provider.observePlay(session, record, civet => {
        adjustments = (civet.personal?.updates ?? 0) - before;
        void app.saveSettings({ civet });
      });
    },
    resultHint: () => {
      const c = provider.activeSettings;
      if (provider.usingSim) return '模拟设备 · 未修改个人判定';
      if (c.manual) return '手动模式 · 未启用自动微调';
      if (!c.personal) return '可在首页完成一次测试谱，启用个人判定。';
      if (provider.wasInterrupted) return '本局有暂停或信号中断，已保留开局配置。';
      return `本局微调 ${adjustments} 次 · 升降 ${c.personal.threshold.toFixed(2)} kPa · 补偿 ${c.sensorOffsetMs} ms`;
    },
    openEditor,
    renderDevicePanel: () => (panel ??= renderDevicePanel(app, provider)),
    titleTag: {
      tag: '灵猫增强模式 · 刚好一拍，肛肛好',
      foot: '请先连接灵猫，或开启「模拟设备」',
      notice: '本页面为增强模式：需 Chrome / Edge 浏览器与蓝牙。仅面向成年人；非 DG-LAB 官方产品，仅作设备兼容说明。',
      noticeUrl: 'https://github.com/dungeonlab-open/dglab-bluetooth-protocol/blob/main/safety-notices/civet.md',
    },
    windowsFor: (s) => (s.civet ?? CIVET_SETTINGS_DEFAULT).windowsMs,
    denyPlay: () =>
      provider.status === 'connected' || provider.status === 'simulated'
        ? null
        : '灵猫未连接：请先在首页连接设备，或开启「模拟设备」后再开始游戏',
  });

  provider.onStatus((s) => {
    if (app.screen === 'play' && (s === 'stale' || s === 'disconnected')) {
      app.requestPause(s === 'stale' ? '传感器信号中断' : '传感器已断开');
    }
  });

  void app.init().then(async () => {
    // 增强模式才把灵猫参数写入设置；普通版与小工具版的设置里不带这些字段
    // 旧滤波管线的补偿与新识别时刻不同，不直接带入自动模式。
    const old = app.settings.civet;
    if (!old || (!old.personal && old.manual === undefined)) {
      await app.saveSettings({ civet: { ...CIVET_SETTINGS_DEFAULT, ...old, sensorOffsetMs: 0, sigmaMs: 0,
        windowsMs: CIVET_SETTINGS_DEFAULT.windowsMs, manual: false } });
    }
    provider.applySettings(app.settings.civet ?? CIVET_SETTINGS_DEFAULT);
  });

  if (import.meta.env.DEV) {
    (window as unknown as { __ganggang: App; __civet: CivetProvider }).__ganggang = app;
    (window as unknown as { __civet: CivetProvider }).__civet = provider;
  }
}

if (localStorage.getItem(GATE_KEY)) boot();
else renderGate();
