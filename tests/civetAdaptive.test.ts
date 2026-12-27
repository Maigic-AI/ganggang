import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Judge } from '../src/core/judge';
import { GameSession, type SessionDeps } from '../src/core/scheduler';
import { CIVET_SETTINGS_DEFAULT, DEFAULT_SETTINGS, type Chart, type CivetSettings } from '../src/core/types';
import { backend } from '../src/storage/backend.idb';
import { getSettings, saveSettings } from '../src/storage/db';
import { CivetProvider } from '../src/providers/civet/civetProvider';
import { AdaptivePressure, PlayLearner } from '../src/providers/civet/adaptive';
import { analyzeTrial, trialChart, type TrialSample } from '../src/providers/civet/trial';
import { startTrial } from '../src/ui/civetTrial';
import type { App, PlayOptions } from '../src/ui/app';

vi.mock('../src/ui/dom', () => ({ h: () => ({}) }));
afterEach(() => vi.restoreAllMocks());

function play(samples: TrialSample[], settings: CivetSettings, options?: Partial<PlayOptions>,
              interrupt?: 'pause' | 'abort' | 'disconnect', chart: Chart = trialChart, source?: CivetProvider) {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
  const provider = source ?? new CivetProvider(() => now);
  provider.status = 'connected';
  provider.applySettings(settings);
  const judge = new Judge(chart.notes, { windows: settings.windowsMs, missGraceSec: provider.lateGraceSec });
  const session = new GameSession({
    provider, judge, chart, buffer: {} as AudioBuffer,
    audio: { play() {}, stop() {}, hitSfx() {} } as unknown as SessionDeps['audio'],
    clock: { start() {}, stop: () => now, songTime: () => now } as unknown as SessionDeps['clock'],
  });
  const saved: CivetSettings[] = [];
  const end = provider.observePlay(session, options?.record ?? true, c => saved.push(c));
  const stop = options?.observe?.(session);
  session.start();
  let inPlay = settings;
  for (const s of samples) {
    now = s.time;
    if (interrupt && now >= 13) {
      if (interrupt === 'abort') { session.abort(); break; }
      if (interrupt === 'disconnect') provider.ble.onDisconnect!();
      else { session.pause(); session.resume(); }
      interrupt = undefined;
    }
    provider.ble.onSample!(now, s.raw);
    session.update();
    if (now < 13) inPlay = provider.activeSettings;
  }
  now = 30;
  if (!session.finished) session.update();
  stop?.();
  end();
  session.dispose();
  options?.onExit?.(session.result);
  return { judge, saved, inPlay, provider };
}

function automaticTrial(samples: TrialSample[], simulated = false) {
  let saved: CivetSettings | undefined;
  const provider = new CivetProvider(() => performance.now() / 1000);
  if (simulated) vi.spyOn(provider, 'usingSim', 'get').mockReturnValue(true);
  const app = {
    settings: { civet: CIVET_SETTINGS_DEFAULT },
    audio: { ctx: { sampleRate: 1000, createBuffer: () => ({ getChannelData: () => new Float32Array(30000) }) } },
    startPlay: (_song: unknown, _chart: Chart, opts: PlayOptions) => {
      // 用同一局的输入源订阅测试谱，不接触硬件或存储。
      play(samples, CIVET_SETTINGS_DEFAULT, opts, undefined, trialChart, provider);
    },
    songTimeNow: () => performance.now() / 1000,
    saveSettings: async (patch: { civet: CivetSettings }) => { saved = patch.civet; return true; },
    setScreen() {},
  };
  startTrial(app as unknown as App, provider, () => {});
  return saved;
}

const clean = Array.from({ length: 290 }, (_, i) => {
  const time = i / 10;
  const high = trialChart.notes.some(n => time > n.t + 0.05 && time < n.t + 0.35);
  return { time, raw: high ? 20 : 17 };
});

describe('自动判定和正式局学习', () => {
  it('模拟、断流和无有效动作不会替换真机设置', () => {
    expect(automaticTrial(clean, true)).toBeUndefined();
    expect(automaticTrial(clean.filter(s => s.time < 10 || s.time > 11))).toBeUndefined();
    expect(automaticTrial(clean.map(s => ({ ...s, raw: 17 })))).toBeUndefined();
  });
  it('500ms 连拍局内学习后可从设置恢复，下一局复用', async () => {
    const profile = automaticTrial(clean)!;
    const chart: Chart = { ...trialChart, notes: Array.from({ length: 12 }, (_, i) => ({ t: 2 + i / 2, type: 'tap' })) };
    const dense = clean.map(({time}) => ({ time: time + 0.05, raw:
      chart.notes.some(n => time > n.t + 0.05 && time < n.t + 0.35) ? 19 : 17 }));
    const first = play(dense, profile, undefined, undefined, chart);
    expect(first.judge.counts.miss).toBe(0);
    expect(first.saved[0]?.personal?.updates).toBe(3);
    const store = new Map();
    vi.spyOn(backend, 'set').mockImplementation(async (key, value) => {
      store.set(key, structuredClone(value));
      return true;
    });
    vi.spyOn(backend, 'get').mockImplementation(async key => store.get(key));
    await saveSettings({ ...DEFAULT_SETTINGS, civet: first.saved[0] });
    const restored = (await getSettings()).civet!;
    expect(restored).toEqual(first.saved[0]);
    expect(play(dense, restored, undefined, undefined, chart).inPlay.personal!.updates).toBeGreaterThan(3);
  });
  it('一次测试后自动应用，正常结算才提交正式局变化', () => {
    const profile = automaticTrial(clean)!;
    expect(profile.personal?.threshold).toBe(0.75);
    expect(profile.sensorOffsetMs).toBe(100);
    const changed = clean.map(s => ({ time: s.time + 0.06, raw: s.raw === 20 ? 19 : s.raw }));
    const r = play(changed, profile);
    expect(r.inPlay.sensorOffsetMs).toBe(112);
    expect(r.inPlay.personal!.threshold).toBeLessThan(0.75);
    expect(r.saved).toEqual([r.provider.activeSettings]);
    expect(profile.personal!.updates).toBe(0);
    for (const why of ['pause', 'abort', 'disconnect'] as const) {
      expect(play(changed, profile, undefined, why).saved).toEqual([]);
    }
    expect(play(changed, profile, { record: false }).saved).toEqual([]);
  });
  it('静息、慢漂和保持时轻微波动不会连发，长按回落到起点附近才松开', () => {
    const p = new AdaptivePressure();
    for (let i = 0; i < 50; i++) expect(p.push(i / 10, 16 + i * 0.02, 0.7).event).toBeUndefined();
    expect(p.push(5, 20, 0.7).event?.type).toBe('contract');
    expect(p.push(5.1, 18.6, 0.7, true).event).toBeUndefined();
    expect(p.push(5.2, 19, 0.7, true).event).toBeUndefined();
    expect(p.push(5.3, 17, 0.7, true).event?.type).toBe('release');
  });
  it('错误或长期单向偏差不能无限改变判定', () => {
    const learner = new PlayLearner(analyzeTrial(clean, CIVET_SETTINGS_DEFAULT).best!.settings);
    for (let i = 0; i < 100; i++) learner.add(230, 2);
    expect(learner.settings.personal!.updates).toBe(0);
    for (let i = 0; i < 100; i++) learner.add(100, 5);
    expect(learner.settings.sensorOffsetMs).toBe(180);
    expect(learner.settings.personal!.threshold).toBeLessThanOrEqual(0.75 * 1.25);
  });
});

// 私人原始数据只从本机显式指定的路径读取，不随仓库分发。
for (const key of ['CIVET_HAND_CSV', 'CIVET_MUSCLE_CSV']) {
  const path = process.env[key];
  it.skipIf(!path)(key + ' 测试谱 → 自动保存 → 正式局逐帧回放', () => {
    const samples = fs.readFileSync(path!, 'utf8').trim().split(/\r?\n/).slice(1).map(line => {
      const [t, x, press] = line.split(',');
      return { time: Number(t), raw: Number(x), press: press ? Number(press) : undefined };
    });
    const fit = analyzeTrial(samples, CIVET_SETTINGS_DEFAULT);
    const profile = automaticTrial(samples);
    expect(profile).toEqual(fit.best!.settings);
    const live = play(samples, profile!);
    console.log(key, fit.actual.hits, profile?.personal, fit.best!.result, live.judge.counts);
    expect(fit.best!.result.hits).toBe(18);
    expect(fit.best!.result.extra).toBe(1);
    expect(live.judge.counts.miss).toBe(0);
    expect(live.judge.judgedUnits).toBe(18);
  });
}
