// 소리 계획(shared/sound.js)대로 소리를 섞고, 정한 크기로 맞춘다.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { levelAt } from '../../shared/sound.js';
import { ffmpeg, grab, loudness, soundArgs } from './ffmpeg.js';

const RATE = 48000;
const BLOCK = 60; // 긴 소리는 1분씩 꺼내서 메모리를 아낀다

async function wav(file, samples) {
  const head = Buffer.alloc(44);
  const size = samples.length * 4;
  head.write('RIFF', 0); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(3, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 8, 28); head.writeUInt16LE(8, 32); head.writeUInt16LE(32, 34); head.write('data', 36); head.writeUInt32LE(size, 40);
  const out = await fsp.open(file, 'w');
  try {
    await out.write(head);
    const body = Buffer.from(samples.buffer, samples.byteOffset, size);
    for (let at = 0; at < size; at += 1 << 26) await out.write(body.subarray(at, Math.min(size, at + (1 << 26))));
  } finally {
    await out.close();
  }
}

/**
 * @param parts plan()의 결과
 * @param pathOf(media id) 파일의 자리
 * @returns 완성된 소리 파일의 자리
 */
export async function mix({ parts, seconds, pathOf, dir, loud = -11, signal = null }) {
  const out = new Float32Array(Math.ceil(seconds * RATE) * 2);
  for (const part of parts) {
    let k = 0;
    const { points } = part;
    const step = part.speed === 1 ? BLOCK : BLOCK * 5; // 빠르기를 바꾼 소리는 이은 자리가 들릴 수 있어서 되도록 통째로 꺼낸다
    for (let off = 0; off < part.dur - 1e-6 && part.at + off < seconds; off += step) {
      const len = Math.min(step, part.dur - off);
      const raw = await grab([...soundArgs(pathOf(part.media), part.in + off * part.speed, len * part.speed + 0.05, part.speed), '-f', 'f32le', '-'], '소리를 꺼내는', { signal });
      const x = raw.byteOffset % 4 ? new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - (raw.length % 8))) : new Float32Array(raw.buffer, raw.byteOffset, (raw.length - (raw.length % 8)) / 4);
      const start = Math.round((part.at + off) * RATE);
      const count = Math.min(x.length / 2, Math.round((part.at + off + len) * RATE) - start, out.length / 2 - start);
      for (let i = 0; i < count; i += 1) {
        const t = (start + i) / RATE;
        while (k < points.length - 2 && t > points[k + 1][0]) k += 1;
        const [[a, u], [b, v]] = [points[k], points[k + 1] ?? points[k]];
        const level = t <= a ? u : t >= b ? v : u + ((v - u) * (t - a)) / (b - a);
        out[(start + i) * 2] += x[i * 2] * level;
        out[(start + i) * 2 + 1] += x[i * 2 + 1] * level;
      }
    }
  }
  const first = path.join(dir, 'mix.wav');
  await wav(first, out);
  const heard = await loudness(first);
  const last = path.join(dir, 'sound.wav');
  if (!heard) { await fsp.rename(first, last); return { file: last, lufs: null }; }
  // 크기를 맞추면 큰 소리가 눌려서 조금 작아진다. 한 번 재고 모자란 만큼 더 키운다
  let up = loud - heard.lufs;
  let now = null;
  for (let turn = 0; turn < 3; turn += 1) {
    await ffmpeg(['-i', first, '-af', `volume=${up.toFixed(2)}dB,alimiter=limit=0.84:level=false:attack=4:release=70:asc=true`, '-ar', String(RATE), '-c:a', 'pcm_f32le', '-y', last], '소리 크기를 맞추는', { signal });
    now = await loudness(last);
    if (!now || Math.abs(now.lufs - loud) < 0.35) break;
    up += Math.max(-6, Math.min(6, loud - now.lufs));
  }
  await fsp.rm(first, { force: true });
  return { file: last, lufs: now?.lufs ?? null, peak: now?.peak ?? null };
}
export { levelAt };
