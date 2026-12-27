import { CIVET_SETTINGS_DEFAULT, type CivetSettings } from '../core/types';
import { downloadText } from '../platform/exportText.web';
import type { CivetProvider } from '../providers/civet/civetProvider';
import { INITIAL_KPA } from '../providers/civet/adaptive';
import { analyzeTrial, trialChart, trialCsv, type TrialSample } from '../providers/civet/trial';
import type { Judge } from '../core/judge';
import type { App } from './app';
import { h } from './dom';

function trialClicks(ctx: AudioContext) {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, rate * 30, rate);
  const data = buffer.getChannelData(0);
  for (const { t } of trialChart.notes) {
    for (let i = 0; i < rate * 0.06; i++) {
      const dt = i / rate;
      data[Math.round(t * rate) + i] = 0.4 * Math.sin(2 * Math.PI * 880 * dt) * Math.exp(-100 * dt);
    }
  }
  return buffer;
}

function describe(c: CivetSettings) {
  const w = c.windowsMs;
  const mode = c.manual ? '手动' : `升降 ${(c.personal?.threshold ?? INITIAL_KPA).toFixed(2)} kPa`;
  return `${mode} · 补偿 ${c.sensorOffsetMs} ms · 判定窗 ±${w.perfect}/${w.great}/${w.ok} ms`;
}

export function startTrial(app: App, provider: CivetProvider, refresh: () => void) {
  const current = app.settings.civet ?? CIVET_SETTINGS_DEFAULT;
  const simulated = provider.usingSim;
  const samples: TrialSample[] = [];
  let interrupted = false;
  let live: Judge;
  const retry = () => startTrial(app, provider, refresh);
  const home = () => app.showHome();
  const chart = trialChart;
  return app.startPlay({ id: 'civet-trial', meta: chart.meta, chart, createdAt: 0 }, chart, {
    record: false,
    buffer: trialClicks(app.audio.ctx),
    observe(session) {
      live = session.judge;
      samples.length = 0;
      interrupted = false;
      let press: number | undefined;
      const offEvent = provider.onEvent(e => {
        if (!session.isPaused && e.type === 'press') press = e.tSong;
      });
      const offSample = provider.onSample(s => {
        if (session.isPaused) { interrupted = true; return; }
        const time = app.songTimeNow() - Math.max(0, performance.now() / 1000 - s.t);
        if (time >= 0) samples.push({ time, raw: s.raw, press });
        press = undefined;
      });
      const offStatus = provider.onStatus(() => { interrupted = true; });
      return () => { offSample(); offEvent(); offStatus(); };
    },
    onExit(result) {
      if (!result?.completed) return home();
      const { actual, best, message } = analyzeTrial(samples, current, interrupted || provider.wasInterrupted, live);
      const hint = (text: string) => h('div', { class: 'hint' }, text);
      const row = (name: string, value: number, prediction?: number, max?: number) =>
        h('div', { class: 'row', style: 'padding:6px 0' }, name,
          h('strong', {}, [value, prediction].filter(n => n !== undefined).map(n => max ? `${n}/${max}` : n).join(' → ')));
      const exportCsv = () => {
        downloadText('civet-trial.csv', trialCsv(samples, current, simulated), 'text/csv');
      };
      const status = hint('已自动应用，正在保存…');
      if (best && !simulated) {
        provider.applySettings(best.settings);
        void app.saveSettings({ civet: best.settings }).then(saved => {
          status.textContent = saved ? '已自动保存。正式游玩时将继续微调。' : '已应用，本次使用有效。';
        });
        refresh();
      }
      app.setScreen(h('div', { class: 'screen center' },
        h('div', { class: 'panel stack', style: 'text-align:left;width:min(100%,580px)' },
          h('h2', {}, simulated ? '模拟设备 · 测试报告' : '你的节拍报告'),
          hint(best ? '本局实测 → 个人配置回放' : '本局实测'),
          row('命中', actual.hits, best?.result.hits, chart.notes.length),
          row('Perfect', actual.perfect, best?.result.perfect),
          row('单拍', actual.singles, best?.result.singles, 6),
          ...actual.doubles.map((d, i) => row(`${d.gap} ms 双拍 · 两下都命中`, d.complete, best?.result.doubles[i]?.complete, 2)),
          row('未匹配按压', actual.extra, best?.result.extra),
          hint(message),
          (best?.result ?? actual).singles >= 4 && (best?.result ?? actual).doubles[2]!.complete < 2
            ? hint('500 ms 双拍仍有漏判。可导出本局 CSV，检查两拍间的气压回落和第二次上升。') : null,
          hint('测试时 · ' + describe(current)),
          best ? hint(`本次测得（${best.count} 个有效单拍）· ${describe(best.settings)}`) : null,
          simulated ? hint('模拟数据仅供演示，不会修改真机设置。') : best ? status : null,
          best && !simulated ? h('button', { class: 'primary', onclick: () => void app.showSelect() }, '开始选歌') : null,
          h('div', { class: 'inline' }, h('button', { onclick: retry }, '再测一次'),
            h('button', { onclick: exportCsv }, '导出本局 CSV'), h('button', { onclick: home }, '返回首页')),
        )), 'result');
    },
  });
}
