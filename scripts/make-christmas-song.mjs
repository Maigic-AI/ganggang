// 生成默认圣诞曲：公有领域旋律《Jingle Bells》（James Lord Pierpont, 1857）的原创合成录音 + 配套谱面。
// 用法：node scripts/make-christmas-song.mjs
// 产物：public/audio/jingle-bells.mp3、public/audio/jingle-bells.gangchart.json、
//       src/content/christmasChart.json（内置歌曲在代码里直接用的谱面）
// 需要系统里有 ffmpeg（用来把合成的 WAV 压成 MP3）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'audio');
fs.mkdirSync(OUT, { recursive: true });

const SR = 44100;
const BPM = 120;
const BEAT = 60 / BPM; // 0.5s
const INTRO_BEATS = 4; // 1 小节雪橇铃前奏
const TOTAL_BEATS = INTRO_BEATS + 64;
const TOTAL_SEC = TOTAL_BEATS * BEAT + 0.8;

// MIDI 音高
const C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67;
const C5 = 72, D5 = 74, E5 = 76, F5 = 77, G5 = 79;
const C3 = 48, F3 = 53, G3 = 55;

// 副歌旋律：[相对旋律起点的拍, MIDI, 时值(拍)]，4/4，共 16 小节
const MELODY = [
  // Jingle bells, jingle bells, jingle all the way
  [0, E4, 1], [1, E4, 1], [2, E4, 2],
  [4, E4, 1], [5, E4, 1], [6, E4, 2],
  [8, E4, 1], [9, G4, 1], [10, C5, 1], [11, D5, 1],
  [12, E5, 4],
  // Oh what fun it is to ride in a one horse open sleigh
  [16, F5, 1], [17, F5, 1], [18, F5, 1], [19, F5, 1],
  [20, F5, 1], [21, E5, 1], [22, E5, 1], [23, E5, 1],
  [24, E5, 1], [25, D5, 1], [26, D5, 1], [27, E5, 1],
  [28, D5, 1], [29, G4, 1], [30, G4, 2],
  // 重复第一段
  [32, E4, 1], [33, E4, 1], [34, E4, 2],
  [36, E4, 1], [37, E4, 1], [38, E4, 2],
  [40, E4, 1], [41, G4, 1], [42, C5, 1], [43, D5, 1],
  [44, E5, 4],
  // 收尾
  [48, F5, 1], [49, F5, 1], [50, F5, 1], [51, F5, 1],
  [52, F5, 1], [53, E5, 1], [54, E5, 1], [55, E5, 1],
  [56, G5, 1], [57, G5, 1], [58, F5, 1], [59, D5, 1],
  [60, C5, 4],
];

// 每小节的和弦根音（C / F / G），只用作低音铺底
const CHORDS = [C3, C3, C3, C3, F3, C3, G3, G3, C3, C3, C3, C3, F3, C3, G3, C3];

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const beatSec = (b) => (INTRO_BEATS + b) * BEAT;
const out = new Float32Array(Math.ceil(TOTAL_SEC * SR));

function addTone(startSec, durSec, fn) {
  const i0 = Math.floor(startSec * SR);
  const n = Math.floor(durSec * SR);
  for (let i = 0; i < n; i++) {
    const idx = i0 + i;
    if (idx < 0 || idx >= out.length) continue;
    out[idx] += fn(i / SR, durSec);
  }
}

// ---- 主旋律：带一点方波泛音的“芯片琴”，轻微颤音 ----
for (const [b, midi, beats] of MELODY) {
  const f = midiHz(midi);
  const dur = beats * BEAT * 0.94;
  addTone(beatSec(b), dur, (t) => {
    const attack = Math.min(1, t / 0.008);
    const decay = 0.72 + 0.28 * Math.exp(-t / 0.16);
    const release = Math.min(1, Math.max(0, (dur - t) / 0.05));
    const ph = 2 * Math.PI * f * t + 0.012 * Math.sin(2 * Math.PI * 5.2 * t);
    const wave = Math.sin(ph) * 0.62 + Math.sin(3 * ph) * 0.22 + Math.sin(5 * ph) * 0.1;
    return wave * attack * decay * release * 0.42;
  });
}

// ---- 低音：每拍一个三角波根音（前奏也铺 C）----
const TRI = (ph) => (2 / Math.PI) * Math.asin(Math.sin(ph));
for (let bar = -1; bar < CHORDS.length; bar++) {
  const root = bar < 0 ? C3 : CHORDS[bar];
  const f = midiHz(root);
  for (let beat = 0; beat < 4; beat++) {
    const start = beatSec(bar * 4 + beat);
    const dur = BEAT * 0.82;
    addTone(start, dur, (t) => {
      const env = Math.min(1, t / 0.006) * Math.exp(-t / 0.32) * Math.min(1, Math.max(0, (dur - t) / 0.03));
      return TRI(2 * Math.PI * f * t) * env * 0.2 + Math.sin(2 * Math.PI * f * 2 * t) * env * 0.05;
    });
  }
}

// ---- 雪橇铃：每个八分音符一下高频噪声（简单 LCG，可复现）----
let seed = 0x1a2b3c4d;
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0xffffffff;
};
for (let k = 0; k < TOTAL_BEATS * 2; k++) {
  const start = k * BEAT * 0.5;
  const accent = k % 2 === 0;
  const dur = accent ? 0.085 : 0.055;
  const amp = accent ? 0.085 : 0.045;
  let prev = 0;
  const buf = new Float32Array(Math.ceil(dur * SR));
  for (let i = 0; i < buf.length; i++) {
    const white = rnd() * 2 - 1;
    const hp = white - prev; // 一阶高通差分，让噪声更“亮”
    prev = white;
    buf[i] = hp * Math.exp(-i / SR / (accent ? 0.024 : 0.016)) * amp;
  }
  const i0 = Math.floor(start * SR);
  for (let i = 0; i < buf.length && i0 + i < out.length; i++) out[i0 + i] += buf[i];
}

// ---- 归一化 + 16-bit PCM WAV ----
let peak = 0;
for (const v of out) peak = Math.max(peak, Math.abs(v));
const gain = peak > 0 ? 0.9 / peak : 1;
const pcm = Buffer.alloc(out.length * 2);
for (let i = 0; i < out.length; i++) {
  const s = Math.max(-1, Math.min(1, out[i] * gain));
  pcm.writeInt16LE(Math.round(s * 32767), i * 2);
}
const wav = Buffer.alloc(44 + pcm.length);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + pcm.length, 4);
wav.write('WAVE', 8);
wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); // PCM
wav.writeUInt16LE(1, 22); // mono
wav.writeUInt32LE(SR, 24);
wav.writeUInt32LE(SR * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(pcm.length, 40);
pcm.copy(wav, 44);

const tmpWav = path.join(os.tmpdir(), 'jingle-bells-ganggang.wav');
fs.writeFileSync(tmpWav, wav);
const mp3 = path.join(OUT, 'jingle-bells.mp3');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmpWav, '-codec:a', 'libmp3lame', '-b:a', '128k', '-ar', String(SR), '-ac', '1', mp3]);
fs.rmSync(tmpWav, { force: true });

// ---- 配套谱面：旋律的长音变 hold（尾部留 MIN_GAP），其余为 tap ----
const notes = MELODY.map(([b, , beats], i) => {
  const t = Math.round(beatSec(b) * 1000) / 1000;
  if (beats >= 2) {
    const next = MELODY[i + 1];
    const nextT = next ? beatSec(next[0]) : t + beats * BEAT;
    const d = Math.min(Math.round(beats * BEAT * 0.75 * 1000) / 1000, Math.floor((nextT - t - 0.2) * 1000) / 1000);
    if (d >= 0.2) return { t, type: 'hold', d };
  }
  return { t, type: 'tap' };
});

const chart = {
  format: 'gangchart',
  version: 1,
  meta: {
    title: '铃儿响叮当 · Jingle Bells',
    artist: 'James Lord Pierpont（1857）',
    charter: 'GangGang 默认圣诞曲',
    bpm: BPM,
    offset: 0,
    audio: 'jingle-bells.mp3',
  },
  notes,
};
const chartText = JSON.stringify(chart, null, 2) + '\n';
fs.writeFileSync(path.join(OUT, 'jingle-bells.gangchart.json'), chartText);
fs.writeFileSync(path.join(ROOT, 'src', 'content', 'christmasChart.json'), chartText);

console.log(`生成完成：${mp3}（${(fs.statSync(mp3).size / 1024).toFixed(0)} KB，约 ${TOTAL_SEC.toFixed(1)}s）`);
console.log(`谱面：${notes.length} 个音符（${notes.filter((n) => n.type === 'hold').length} 个 hold）`);
