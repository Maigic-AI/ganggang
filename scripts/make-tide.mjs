// 原创《潮汐小憩》。运行 node scripts/make-tide.mjs，依赖本机 ffmpeg。
import { writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const bpm = 80, beat = 60 / bpm, bar = 4 * beat;
const rate = 32000, length = 38 * bar * rate;
const left = new Float32Array(length), right = new Float32Array(length);
const tau = 2 * Math.PI;
const hz = m => 440 * 2 ** ((m - 69) / 12);
let seed = 4321;
const noise = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2147483648 - 1;

function voice(start, duration, gain, pan, sample) {
  const first = Math.round(start * rate);
  const n = Math.min(Math.floor(duration * rate), length - first);
  const l = gain * Math.sqrt(1 - pan), r = gain * Math.sqrt(1 + pan);
  for (let i = 0; i < n; i++) {
    const x = sample(i / rate) * Math.min(1, (n - i) / 480);
    left[first + i] += x * l;
    right[first + i] += x * r;
  }
}

// 电钢琴、短音木琴和指弹低音共用带衰减的调频音色。
function key(t, m, vol, pan, decay = 1, bright = 0.5) {
  const w = tau * hz(m);
  voice(t, decay * 4, vol, pan, s => {
    const a = w * s;
    return Math.min(1, s * 220) * Math.exp(-s / decay) *
      (Math.sin(a + bright * Math.exp(-s * 7) * Math.sin(2.003 * a)) +
       0.23 * Math.sin(1.002 * a) + 0.15 * Math.sin(2 * a) * Math.exp(-s * 3));
  });
}
function guide(t, m, duration) {
  key(t, m, 0.175, 0, 0.31, 1.45);
  key(t, m + 12, 0.045, -0.1, 0.18, 0.8);
  if (!duration) return;
  // 长音在尾判定位置收束，低八度的柔和回答提示放松。
  const w = tau * hz(m);
  voice(t, duration, 0.12, 0, s => {
    const a = w * s + 0.12 * Math.sin(4.6 * tau * s) * Math.min(s, 1);
    return Math.min(1, s * 8, (duration - s) * 9) * (0.9 + 0.1 * Math.cos(tau * s / beat)) *
      (Math.sin(a) + 0.15 * Math.sin(2 * a) + 0.08 * Math.sin(3 * a));
  });
  key(t + duration, m - 12, 0.095, 0.22, 0.6, 0.25);
  key(t + duration + beat / 2, m - 17, 0.06, -0.18, 0.45);
}

function beatKit(t, strength, open) {
  const kick = (at, vol) => voice(at, 0.43, strength * vol, 0,
    s => Math.min(s * 600, 1) * Math.sin(tau * (51 * s + 1.37 * (1 - Math.exp(-53 * s)))) * Math.exp(-12 * s));
  kick(t, 0.19);
  if (open) kick(t + 2.5 * beat, 0.11);
  for (let k = 0; k < 8; k++) {
    let prev = 0;
    const at = t + k * beat / 2 + (k % 2 ? 0.026 : 0);
    voice(at, 0.15, strength * (k % 2 ? 0.013 : 0.023), 0.38, s => {
      const a = noise(), hp = a - prev;
      prev = a;
      return hp * Math.exp(-46 * s);
    });
    if (k === 2 || k === 6) {
      let low = 0;
      voice(at + 0.012, 0.21, strength * 0.087, -0.19, s => {
        low = 0.55 * low + 0.45 * noise();
        return (low + Math.sin(tau * 219 * s) * 0.46) * Math.exp(-24 * s);
      });
    }
  }
}

// D 大调。两段四句，第二段换低音走向，伴奏从半拍拨弦发展到切分。
const chords = {
  D: [38, 57, 61, 64, 66], G: [43, 54, 59, 62, 69], Bm: [35, 57, 62, 66, 73],
  A: [33, 55, 59, 61, 64], Em: [40, 55, 59, 62, 66], Fsm: [42, 57, 61, 64, 69],
  Ds: [38, 57, 62, 66, 71], As: [33, 55, 59, 62, 64],
};
const harmony = ('G As ' +
  'D Fsm G As Bm G Em A G D Em As D Bm G A ' +
  'Bm Fsm G D Em G As A G Fsm Bm Em Ds G As A ' +
  'G A Bm Ds').split(' ');
if (harmony.length !== 38) throw new Error('小节数不符');
const replies = [
  [69, 71, 74, 73, 69, 64], [66, 69, 71, 66, 64, 61],
  [71, 69, 66, 64, 62, 64], [66, 64, 62, 69, 71, 73],
  [73, 74, 78, 76, 74, 69], [71, 74, 76, 73, 71, 69],
  [69, 66, 64, 62, 66, 67], [66, 69, 71, 69, 64, 61],
];
for (let b = 0; b < harmony.length; b++) {
  const t = b * bar, [root, ...tones] = chords[harmony[b]];
  const answer = b >= 2 && b < 34 && (b - 2) % 4 !== 0;
  const lift = b >= 18 && b < 32;
  const strength = b < 2 || b >= 32 ? 0.4 : lift ? 1 : 0.77;
  if (b < 37) beatKit(t, strength, lift && answer);
  key(t, root, 0.135, 0, 0.98, 0.28);
  if (answer) key(t + 2.5 * beat, root + 12, 0.063, 0, 0.36, 0.2);
  tones.forEach((m, i) => {
    const pan = [-0.48, 0.31, -0.22, 0.5][i];
    key(t + 0.023 * i, m, 0.047, pan, 1.14);
    if (i < 3) {
      const w = tau * hz(m);
      voice(t, 3.6, 0.025, -pan, s => Math.sin(Math.PI * s / 3.6) ** 2 *
        (Math.sin(w * s) + 0.55 * Math.sin(w * s * 0.996)));
    }
    if (b < 34 && (answer || b < 2)) key(t + beat * (i + 0.53), m, 0.032, pan, 0.25, 0.72);
  });
  if (b >= 2 && b < 34 && (b - 2) % 4 === 0) {
    const phrase = (b - 2) / 4;
    const rhythm = phrase % 2 ? [5, 6.5, 7, 8.5, 10, 12] : [5.5, 6, 7.5, 9, 10, 12.5];
    replies[phrase].forEach((m, i) => key(t + beat * rhythm[i], m, 0.072, i % 2 ? -0.23 : 0.24, i === 5 ? 0.8 : 0.38, 0.28));
  }
}
const notes = [];
[78, 76, 74, 81, 78, 76, 79, 74].forEach((m, i) => {
  const t = (2 + 4 * i) * bar, d = [3, 3, 4, 4, 4, 4, 3, 3][i] * beat;
  notes.push({ type: 'hold', t, d });
  guide(t, m, d);
});
[83, 81, 78, 74].forEach((m, i) => {
  const t = (34 + i) * bar;
  notes.push({ type: 'tap', t });
  guide(t, m, 0);
});

// 左右交错的短反射，末小节平滑淡出。
const pcm = new Float32Array(length * 2);
for (let i = 0; i < length; i++) {
  const a = left[i], b = right[i];
  left[i] = a + 0.17 * (right[i - 6671] ?? 0) + 0.11 * (left[i - 12000] ?? 0);
  right[i] = b + 0.17 * (left[i - 7963] ?? 0) + 0.11 * (right[i - 12000] ?? 0);
  const fade = Math.min(1, (length - i) / (rate * 2));
  pcm[2 * i] = Math.tanh(left[i] * 1.6) * fade;
  pcm[2 * i + 1] = Math.tanh(right[i] * 1.6) * fade;
}
const mp3 = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(rate), '-ac', '2',
  '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '56k', '-metadata', 'title=潮汐小憩', 'public/audio/tide.mp3'],
  { input: Buffer.from(pcm.buffer), stdio: ['pipe', 'inherit', 'inherit'] });
if (mp3.error || mp3.status !== 0) throw mp3.error ?? new Error('编码失败');
const meta = { title: '潮汐小憩', artist: 'GangGang', charter: 'GangGang', bpm, offset: 0, audio: 'tide.mp3' };
const json = JSON.stringify({ format: 'gangchart', version: 1, meta, notes }, null, 2) + '\n';
for (const dest of ['src/content/tideChart.json', 'public/audio/tide.gangchart.json']) writeFileSync(dest, json);
