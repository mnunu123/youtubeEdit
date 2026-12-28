// 소리 계획(shared/sound.js)대로 소리를 섞고, 정한 크기로 맞춘다.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { levelAt } from '../../shared/sound.js';
import { ffmpeg, grab, loudness, tempo } from './ffmpeg.js';

const RATE = 48000;

function wav(samples) {
  const head = Buffer.alloc(44);
  const size = samples.length * 4;
  head.write('RIFF', 0); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(3, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 8, 28); head.writeUInt16LE(8, 32); head.writeUInt16LE(32, 34); head.write('data', 36); head.writeUInt32LE(size, 40);
  return Buffer.concat([head, Buffer.from(samples.buffer, samples.byteOffset, size)]);
}

/**
 * @param parts plan()의 결과
 * @param pathOf(media id) 파일의 자리
 * @returns 완성된 소리 파일의 자리
 */
export async function mix({ parts, seconds, pathOf, dir, loud = -11, signal = null }) {
  const out = new Float32Array(Math.ceil(seconds * RATE) * 2);
  for (const part of parts) {
    if (part.at >= seconds) continue;
    const filter = tempo(part.speed);
    const raw = await grab(['-ss', part.in.toFixed(4), '-t', (part.dur * part.speed + 0.05).toFixed(4), '-i', pathOf(part.media), '-vn', '-ac', '2', '-ar', String(RATE), ...(filter ? ['-af', filter] : []), '-f', 'f32le', '-'], '소리를 꺼내는', { signal });
    const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length - (raw.length % 8))));
    const start = Math.round(part.at * RATE);
    const count = Math.min(x.length / 2, Math.round(part.dur * RATE), out.length / 2 - start);
    let k = 0;
    const { points } = part;
    for (let i = 0; i < count; i += 1) {
      const t = part.at + i / RATE;
      while (k < points.length - 2 && t > points[k + 1][0]) k += 1;
      const [[a, u], [b, v]] = [points[k], points[k + 1] ?? points[k]];
      const level = t <= a ? u : t >= b ? v : u + ((v - u) * (t - a)) / (b - a);
      out[(start + i) * 2] += x[i * 2] * level;
      out[(start + i) * 2 + 1] += x[i * 2 + 1] * level;
    }
  }
  const first = path.join(dir, 'mix.wav');
  await fsp.writeFile(first, wav(out));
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
