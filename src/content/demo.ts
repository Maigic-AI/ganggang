import { MIN_GAP, MIN_HOLD, makeChart, parseChart } from '../core/chart';
import type { Chart, Note, SongEntry } from '../core/types';

/**
 * 内置演示曲：pattern 数据 → OfflineAudioContext 渲染成 AudioBuffer，
 * 谱面从同一段旋律数据推导，天然对齐、无外部素材。
 */
export const DEMO_ID = 'demo';
export const DEMO_BPM = 90;

const STEP_SEC = 60 / DEMO_BPM / 4; // 16 分音符
const INTRO_BARS = 1;
const A_BARS = 8;
const B_BARS = 8;
const A2_BARS = 6;
const OUTRO_BARS = 1;
const TOTAL_BARS = INTRO_BARS + A_BARS + B_BARS + A2_BARS + OUTRO_BARS;

interface Ev {
  s: number;
  m: number;
  l: number;
}

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// A 小调：Am – F – C – G，每和弦 2 小节
const CHORDS = [
  { bass: 45, tones: [69, 72, 76] },
  { bass: 41, tones: [69, 72, 77] },
  { bass: 48, tones: [67, 72, 76] },
  { bass: 43, tones: [67, 71, 74] },
];
const chordAt = (bar: number) => CHORDS[Math.floor(bar / 2) % 4]!;

type Motif = [step: number, tone: number, len: number][];
// 每个动机覆盖 2 小节（32 个 16 分音步），只用 8 分音格
const MOTIF_A: Motif = [
  [0, 0, 2], [2, 1, 2], [4, 2, 4], [8, 1, 2], [10, 2, 2], [12, 1, 6],
  [16, 2, 2], [18, 1, 2], [20, 0, 8], [28, 0, 2], [30, 1, 2],
];
const MOTIF_B: Motif = [
  [0, 2, 2], [2, 1, 2], [4, 2, 2], [6, 1, 2], [8, 2, 4], [12, 0, 6],
  [16, 1, 2], [18, 2, 2], [20, 1, 2], [22, 0, 2], [24, 1, 4], [28, 2, 6],
];
const MOTIF_A2: Motif = [
  [0, 0, 2], [2, 1, 2], [4, 2, 2], [6, 1, 2], [8, 2, 6], [16, 1, 2], [18, 2, 2], [20, 0, 2], [22, 1, 2], [24, 2, 10],
];

interface Score {
  lead: Ev[];
  bass: Ev[];
  kick: number[];
  snare: number[];
  hat: number[];
  openHat: number[];
}

function buildScore(): Score {
  const score: Score = { lead: [], bass: [], kick: [], snare: [], hat: [], openHat: [] };
  for (let bar = 0; bar < TOTAL_BARS; bar++) {
    const base = bar * 16;
    if (bar < INTRO_BARS) {
      for (let s = 0; s < 16; s += 2) score.hat.push(base + s);
      for (let s = 12; s < 16; s++) score.snare.push(base + s);
      score.kick.push(base);
      continue;
    }
    const rel = bar - INTRO_BARS;
    if (rel >= A_BARS + B_BARS + A2_BARS) {
      score.kick.push(base);
      score.bass.push({ s: base, m: 45, l: 16 });
      score.lead.push({ s: base, m: 69, l: 16 });
      score.lead.push({ s: base, m: 72, l: 16 });
      score.lead.push({ s: base, m: 76, l: 16 });
      continue;
    }
    const section = rel < A_BARS ? 'A' : rel < A_BARS + B_BARS ? 'B' : 'A2';
    const ch = chordAt(rel);
    if (rel % 2 === 0) {
      const motif = section === 'A' ? MOTIF_A : section === 'B' ? MOTIF_B : MOTIF_A2;
      for (const [s, tone, len] of motif) score.lead.push({ s: base + s, m: ch.tones[tone]!, l: len });
    }
    for (const s of [0, 3, 6, 8, 11, 14]) {
      const pop = s === 14;
      score.bass.push({ s: base + s, m: ch.bass + (pop ? 12 : 0), l: pop ? 2 : 3 });
    }
    score.kick.push(base, base + 8);
    if (section === 'B') score.kick.push(base + 10);
    score.snare.push(base + 4, base + 12);
    for (let s = 0; s < 16; s += 2) score.hat.push(base + s);
    if (section === 'B' && rel % 2 === 1) score.openHat.push(base + 14);
  }
  return score;
}

const SCORE = buildScore();
/** 合成音与谱面共用同一个时间原点（比 0 晚 50ms）：节拍线 / 脉冲也用它作为 meta.offset */
const STEP_OFFSET = 0.05;
const stepTime = (s: number) => s * STEP_SEC + STEP_OFFSET;
export const DEMO_DURATION = TOTAL_BARS * 16 * STEP_SEC + 1.5;

// ---------- 合成器（OfflineAudioContext 与实时 AudioContext 通用） ----------

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function env(gain: GainNode, t: number, peak: number, attack: number, decay: number): void {
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0008, t + attack + decay);
}

function synthKick(ctx: BaseAudioContext, dest: AudioNode, t: number): void {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(160, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
  env(g, t, 1, 0.002, 0.3);
  osc.connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + 0.35);
}

function synthSnare(ctx: BaseAudioContext, dest: AudioNode, noise: AudioBuffer, t: number): void {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900;
  bp.Q.value = 0.7;
  const g = ctx.createGain();
  env(g, t, 0.55, 0.002, 0.17);
  src.connect(bp).connect(g).connect(dest);
  src.start(t);
  src.stop(t + 0.2);

  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(200, t);
  osc.frequency.exponentialRampToValueAtTime(120, t + 0.08);
  env(og, t, 0.4, 0.002, 0.1);
  osc.connect(og).connect(dest);
  osc.start(t);
  osc.stop(t + 0.12);
}

function synthHat(ctx: BaseAudioContext, dest: AudioNode, noise: AudioBuffer, t: number, open: boolean): void {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 8200;
  const g = ctx.createGain();
  env(g, t, 0.16, 0.001, open ? 0.28 : 0.05);
  src.connect(hp).connect(g).connect(dest);
  src.start(t);
  src.stop(t + (open ? 0.32 : 0.08));
}

function synthBass(ctx: BaseAudioContext, dest: AudioNode, t: number, hz: number, dur: number): void {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = hz;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 520;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.34, t + 0.012);
  g.gain.setValueAtTime(0.34, t + dur - 0.06);
  g.gain.linearRampToValueAtTime(0, t + dur);
  osc.connect(lp).connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function synthLead(ctx: BaseAudioContext, dest: AudioNode, t: number, hz: number, dur: number): void {
  const g = ctx.createGain();
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(3200, t);
  lp.frequency.exponentialRampToValueAtTime(1400, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.2, t + 0.006);
  g.gain.setValueAtTime(0.2, t + Math.max(0.01, dur - 0.08));
  g.gain.linearRampToValueAtTime(0, t + dur);
  for (const detune of [-7, 7]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = hz;
    osc.detune.value = detune;
    osc.connect(lp);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
  lp.connect(g).connect(dest);
}

let bufferPromise: Promise<AudioBuffer> | null = null;

export function renderDemoBuffer(): Promise<AudioBuffer> {
  if (bufferPromise) return bufferPromise;
  bufferPromise = (async () => {
    const sampleRate = 44100;
    const ctx = new OfflineAudioContext(2, Math.ceil(DEMO_DURATION * sampleRate), sampleRate);
    const noise = noiseBuffer(ctx);

    const master = ctx.createGain();
    master.gain.value = 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);

    // 主旋律挂一个轻延迟，增加空间感
    const leadBus = ctx.createGain();
    const delay = ctx.createDelay(1);
    delay.delayTime.value = STEP_SEC * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    leadBus.connect(master);
    leadBus.connect(delay).connect(fb).connect(delay);
    delay.connect(wet).connect(master);

    for (const s of SCORE.kick) synthKick(ctx, master, stepTime(s));
    for (const s of SCORE.snare) synthSnare(ctx, master, noise, stepTime(s));
    for (const s of SCORE.hat) synthHat(ctx, master, noise, stepTime(s), false);
    for (const s of SCORE.openHat) synthHat(ctx, master, noise, stepTime(s), true);
    for (const e of SCORE.bass) synthBass(ctx, master, stepTime(e.s), midiHz(e.m), e.l * STEP_SEC * 0.9);
    for (const e of SCORE.lead) synthLead(ctx, leadBus, stepTime(e.s), midiHz(e.m), e.l * STEP_SEC * 0.95);

    return ctx.startRendering();
  })();
  return bufferPromise;
}

export function buildDemoChart(): Chart {
  const notes: Note[] = [];
  // 同一步多个旋律音（结尾和弦）只取一个，时值取最长
  const byStep = new Map<number, Ev>();
  for (const e of SCORE.lead) {
    const prev = byStep.get(e.s);
    if (!prev || e.l > prev.l) byStep.set(e.s, e);
  }
  const lead = [...byStep.values()].sort((a, b) => a.s - b.s);
  lead.forEach((e, i) => {
    const t = Math.round(stepTime(e.s) * 1000) / 1000;
    const next = lead[i + 1];
    const gap = next ? stepTime(next.s) - t : Infinity;
    // hold 必须在下个音符前留出 MIN_GAP，否则降级为 tap
    const maxD = gap - MIN_GAP;
    const wantD = e.l * STEP_SEC * 0.8;
    if (e.l >= 6 && wantD >= MIN_HOLD) {
      const d = Math.min(wantD, Math.floor(maxD * 1000) / 1000);
      if (d >= MIN_HOLD) {
        notes.push({ t, type: 'hold', d });
        return;
      }
    }
    notes.push({ t, type: 'tap' });
  });
  const chart = makeChart(
    { title: '刚好一拍', artist: 'GangGang 内置演示曲', charter: 'GangGang', bpm: DEMO_BPM, offset: STEP_OFFSET, audio: 'demo' },
    notes,
  );
  // 自检：内置谱面必须满足谱面规则
  parseChart(JSON.parse(JSON.stringify(chart)));
  return chart;
}

export function demoSong(): SongEntry {
  const chart = buildDemoChart();
  return { id: DEMO_ID, meta: chart.meta, chart, builtin: true, createdAt: 0 };
}

export const DEMO_SONG: SongEntry = demoSong();
