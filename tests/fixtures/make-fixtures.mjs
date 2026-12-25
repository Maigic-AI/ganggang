// 生成测试夹具：一段 120 BPM 的滴答声 WAV + 对应谱面 JSON
// 用法：node tests/fixtures/make-fixtures.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const sampleRate = 44100;
const bpm = 120;
const beat = 60 / bpm;
const beats = 16; // 8 秒
const total = Math.ceil(beats * beat * sampleRate) + sampleRate; // 末尾留 1 秒
const pcm = new Int16Array(total);

// 每个 1/4 拍一个 880Hz 短音（强调拍 1320Hz），另加一个持续低音铺底
for (let b = 0; b < beats; b++) {
  const start = Math.floor(b * beat * sampleRate);
  const len = Math.floor(0.12 * sampleRate);
  const freq = b % 4 === 0 ? 1320 : 880;
  for (let i = 0; i < len; i++) {
    const env = Math.exp(-i / (sampleRate * 0.03));
    pcm[start + i] = Math.max(-32768, Math.min(32767, pcm[start + i] + Math.sin((2 * Math.PI * freq * i) / sampleRate) * 0.5 * env * 32767));
  }
}
for (let i = 0; i < total; i++) {
  pcm[i] = Math.max(-32768, Math.min(32767, pcm[i] + Math.sin((2 * Math.PI * 110 * i) / sampleRate) * 0.08 * 32767));
}

const buf = Buffer.alloc(44 + pcm.length * 2);
buf.write('RIFF', 0);
buf.writeUInt32LE(36 + pcm.length * 2, 4);
buf.write('WAVE', 8);
buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(sampleRate, 24);
buf.writeUInt32LE(sampleRate * 2, 28);
buf.writeUInt16LE(2, 32);
buf.writeUInt16LE(16, 34);
buf.write('data', 36);
buf.writeUInt32LE(pcm.length * 2, 40);
for (let i = 0; i < pcm.length; i++) buf.writeInt16LE(pcm[i], 44 + i * 2);
writeFileSync(join(here, 'beep.wav'), buf);

// 谱面：与滴答对齐；第 8、9 拍做成 hold
const notes = [];
for (let b = 1; b < beats; b++) {
  const t = Math.round(b * beat * 1000) / 1000;
  if (b === 8) notes.push({ t, type: 'hold', d: 0.8 }); // 覆盖第 8、9 拍，结束 4.8s，下一音符 5.0s
  else if (b === 9) continue;
  else notes.push({ t, type: 'tap' });
}
const chart = {
  format: 'gangchart',
  version: 1,
  meta: { title: '测试滴答', artist: 'fixtures', charter: 'test', bpm, offset: 0, audio: 'beep.wav' },
  notes,
};
writeFileSync(join(here, 'beep.gangchart.json'), JSON.stringify(chart, null, 2));
writeFileSync(join(here, 'beep.bad.json'), JSON.stringify({ format: 'gangchart', version: 1, meta: { title: '坏谱面', bpm: 120 }, notes: [{ t: 1, type: 'tap' }, { t: 1, type: 'tap' }] }, null, 2));
console.log('fixtures written:', here);
