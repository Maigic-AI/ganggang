import {
  calibrateLatency,
  calibrateRef,
  exportSamplesCsv,
  intervalStats,
  windowsFromSigma,
} from '../providers/civet/calibration';
import { RECONNECT_GUIDE, STATUS_LABEL, type CivetProvider, type CivetStatus } from '../providers/civet/civetProvider';
import { CIVET_SETTINGS_DEFAULT } from '../core/types';
import type { App } from './app';
import { h, toast } from './dom';
import { startTrial } from './civetTrial';

const STATUS_TONE: Record<CivetStatus, string> = {
  unsupported: 'bad',
  idle: '',
  connecting: 'warn',
  connected: 'ok',
  stale: 'warn',
  disconnected: 'bad',
  reconnecting: 'warn',
  simulated: 'ok',
};

const STATUS_HINT: Record<CivetStatus, string> = {
  unsupported: '需要 Chrome / Edge 桌面版或 Android Chrome；也可先用「模拟设备」体验。',
  idle: '打开灵猫电源后点「连接灵猫」，在弹窗中选择名称以 47L124000 开头的设备。若扫不到，请连按 5 次电源键进入可发现模式。',
  connecting: '正在连接…',
  connected: '已连接，正在接收气压数据。自动模式无需归零。',
  stale: '超过 1 秒未收到数据，已自动暂停。请检查设备。',
  disconnected: RECONNECT_GUIDE,
  reconnecting: '正在尝试重连…',
  simulated: '模拟设备运行中：按住空格模拟收缩。',
};

export function renderDevicePanel(app: App, provider: CivetProvider): HTMLElement {
  const statusTag = h('span', { class: 'tag' }, STATUS_LABEL[provider.status]);
  const meterFill = h('div');
  const meter = h('div', { class: 'meter' }, meterFill);
  const info = h('div', { class: 'hint', style: 'font-variant-numeric:tabular-nums' }, '');
  const stage = h('div', { class: 'stage' }, '');
  let busy = false;
  let lastInfoRefresh = 0;
  const summary = h('div', { class: 'hint', style: 'margin-top:8px' });
  const syncParams: (() => void)[] = [];
  const refreshSettings = () => {
    const c = app.settings.civet ?? CIVET_SETTINGS_DEFAULT;
    summary.textContent = c.manual ? `手动模式 · 延迟补偿 ${c.sensorOffsetMs} ms` : c.personal
      ? `个人判定 · 升降 ${c.personal.threshold.toFixed(2)} kPa · 补偿 ${c.sensorOffsetMs} ms · 累计微调 ${c.personal.updates} 次`
      : '自动判定 · 首次使用建议先玩一次测试谱，无需归零或手动标定。';
    manualControls.style.display = c.manual ? '' : 'none';
    modeBtn.textContent = c.manual ? '恢复自动判定' : '切换至旧版手动判定';
    syncParams.forEach(sync => sync());
  };

  const refreshStatus = () => {
    statusTag.textContent = STATUS_LABEL[provider.status];
    statusTag.className = `tag ${STATUS_TONE[provider.status]}`;
    info.textContent = STATUS_HINT[provider.status];
    simBtn.textContent = provider.usingSim ? '停止模拟' : '模拟设备';
    connectBtn.disabled = !provider.supported || busy;
    reconnectBtn.disabled = !provider.supported || !provider.ble.device || busy;
  };

  const refreshStats = () => {
    const now = performance.now();
    if (now - lastInfoRefresh < 1000) return;
    lastInfoRefresh = now;
    refreshSettings();
    if (!provider.usingSim && provider.status !== 'connected' && provider.status !== 'stale') return;
    const st = intervalStats(provider.log);
    const s = provider.latest;
    const parts = [`原始 ${s ? s.raw.toFixed(2) : '—'} kPa`, `相对 ${(s ? s.deltaKpa : 0).toFixed(2)} kPa`];
    if (provider.log.length >= 20) parts.push(`Δ 范围 ${provider.deltaMin.toFixed(2)} ~ ${provider.deltaMax.toFixed(2)} kPa`);
    if (st.count) parts.push(`间隔均值 ${st.meanMs}ms / P95 ${st.p95Ms}ms`);
    if (provider.battery !== null) parts.push(`电量 ${provider.battery}%`);
    info.textContent = parts.join(' · ');
    const diag = provider.diagnose();
    if (!busy) stage.textContent = diag ?? '';
  };

  const setBusy = (v: boolean) => {
    busy = v;
    refreshStatus();
  };

  const run = async (fn: () => Promise<void>, doneMsg?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      if (doneMsg) toast(doneMsg);
    } catch (e) {
      stage.textContent = (e as Error).message;
      toast((e as Error).message);
    } finally {
      setBusy(false);
      refreshStatus();
    }
  };

  const connectBtn = h('button', { class: 'primary sm', onclick: () => void run(() => provider.connect()) }, '连接灵猫') as HTMLButtonElement;
  const reconnectBtn = h('button', { class: 'sm', onclick: () => void run(() => provider.reconnect()) }, '重连') as HTMLButtonElement;
  const simBtn = h('button', { class: 'sm', onclick: () => (provider.usingSim ? provider.disconnect() : provider.startSimulated(), refreshStatus()) }, '模拟设备');

  const tareBtn = h('button', { class: 'sm', onclick: () => void run(async () => {
    await provider.tare();
    toast('已归零：请保持放松状态 2 秒以建立基线');
  }) }, '归零');

  const refBtn = h('button', { class: 'sm', onclick: () =>
    void run(async () => {
      const ref = await calibrateRef(provider, (m) => (stage.textContent = m));
      const civet = { ...CIVET_SETTINGS_DEFAULT, ...app.settings.civet, ref };
      await app.saveSettings({ civet });
      provider.applySettings(civet);
      stage.textContent = `力度标定完成：ref = ${ref.toFixed(2)} kPa`;
    }),
  }, '标定力度');

  const latencyBtn = h('button', { class: 'sm', onclick: () =>
    void run(async () => {
      const r = await calibrateLatency(provider, app.audio, { onStage: (m) => (stage.textContent = m) });
      const civet = { ...CIVET_SETTINGS_DEFAULT, ...app.settings.civet, sensorOffsetMs: r.muMs, sigmaMs: r.sigmaMs, windowsMs: windowsFromSigma(r.sigmaMs) };
      await app.saveSettings({ civet });
      provider.applySettings(civet);
      refreshSettings();
      stage.textContent = `延迟标定完成：μ = ${r.muMs} ms，σ = ${r.sigmaMs} ms（${r.n} 次）→ 判定窗 ±${civet.windowsMs.perfect}/${civet.windowsMs.great}/${civet.windowsMs.ok} ms`;
    }),
  }, '标定延迟');

  const csvBtn = h('button', { class: 'sm', onclick: () => (provider.log.length ? exportSamplesCsv(provider.log) : toast('还没有采样数据')) }, '导出采样 CSV');

  const c = app.settings.civet ?? CIVET_SETTINGS_DEFAULT;
  const param = (label: string, key: 'thetaHi' | 'thetaLoRatio' | 'alpha', min: number, max: number, step: number) => {
    const value = c[key];
    const fmt = (v: number) => v.toFixed(2);
    const val = h('span', { class: 'value' }, fmt(value));
    const input = h('input', { type: 'range', min, max, step, value }) as HTMLInputElement;
    syncParams.push(() => {
      const settings = app.settings.civet ?? CIVET_SETTINGS_DEFAULT;
      input.value = String(settings[key]);
      val.textContent = fmt(input.valueAsNumber);
    });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      val.textContent = fmt(v);
      void (async () => {
        const civet = { ...CIVET_SETTINGS_DEFAULT, ...app.settings.civet };
        civet[key] = v;
        await app.saveSettings({ civet });
        provider.applySettings(app.settings.civet ?? CIVET_SETTINGS_DEFAULT);
      })();
    });
    return h('div', { class: 'row', style: 'padding:4px 0' }, h('label', { class: 'hint' }, label), input, h('div', { class: 'value' }, val));
  };

  const modeBtn = h('button', { class: 'sm', onclick: () => {
    if (busy || provider.usingSim) return toast('请先结束当前操作或模拟');
    const old = app.settings.civet ?? CIVET_SETTINGS_DEFAULT;
    const civet = { ...old, manual: !old.manual, sensorOffsetMs: old.manual ? old.personal?.trialOffsetMs ?? 0 : 0,
      windowsMs: CIVET_SETTINGS_DEFAULT.windowsMs };
    provider.applySettings(civet);
    void app.saveSettings({ civet });
    refreshSettings();
  } });
  const manualControls = h('div', { class: 'stack' },
    h('div', { class: 'inline' }, tareBtn, refBtn, latencyBtn),
    param('收缩阈值 θ_hi（× ref）', 'thetaHi', 0.2, 0.7, 0.01),
    param('退出阈值比例（滞回）', 'thetaLoRatio', 0.3, 0.8, 0.05),
    param('低通系数 α', 'alpha', 0.2, 0.8, 0.05),
  );
  provider.onStatus(refreshStatus);
  provider.onSample((s) => {
    meterFill.style.width = `${Math.min(100, Math.max(0, s.p * 100))}%`;
    refreshStats();
  });
  refreshStatus();
  refreshSettings();

  return h(
    'div',
    { class: 'panel', style: 'text-align:left' },
    h('div', { class: 'row', style: 'padding:0 0 10px' }, h('span', { style: 'font-size:20px' }, '灵猫传感器'), statusTag),
    meter,
    h('div', { style: 'height:10px' }),
    info,
    h('div', { style: 'height:10px' }),
    h('div', { class: 'inline' }, connectBtn, h('button', { class: 'sm', disabled: !provider.supported, onclick: () => void run(() => provider.connect(true)) }, '按服务搜索'), reconnectBtn, h('button', { class: 'sm', onclick: () => provider.disconnect() }, '断开'), simBtn),
    h('div', { style: 'height:8px' }),
    stage,
    summary,
    h('button', { class: 'primary sm', style: 'margin-top:12px', onclick: () => {
      if (busy) return toast('请等待当前操作完成');
      void startTrial(app, provider, refreshSettings);
    } }, '测试谱 · 自动校准'),
    h('div', { class: 'hint', style: 'margin-top:6px' }, '约 30 秒 · 跟随音符自然完成 6 个单拍和 6 组双拍。有效的真机测试会自动保存个人判定，正式游玩时继续微调。'),
    h('details', { style: 'margin-top:8px' }, h('summary', { class: 'hint', style: 'cursor:pointer' }, '调试与数据导出'),
      h('div', { class: 'inline' }, csvBtn, modeBtn), manualControls),
  );
}
