// 완성본을 만든다. 원본에서 한 장씩 풀어서, 미리보기와 같은 함수로 그리고, 영상으로 묶는다.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { camera, draw, fitting } from '../../shared/compose.js';
import { end, mainOf, total } from '../../shared/project.js';
import { killTree } from '../proc.js';
import { createCanvas, toCanvas } from './canvas.js';
import { MediaError, lastWords, spawnFfmpeg, tame } from './ffmpeg.js';
import { mix } from './mix.js';

/** 조각이 나오는 동안 원본의 어디까지 보이는지. 안 보이는 곳은 풀지 않아서 빨라진다 */
function region(p, item, media, box) {
  const img = { w: media.w, h: media.h };
  if (item.fit === 'blur') return { x: 0, y: 0, w: media.w, h: media.h, scale: 1 };
  let [x0, y0, x1, y1, most] = [Infinity, Infinity, 0, 0, 0];
  const steps = item.camTo || item.fx ? [0, 1, 2, 4, 6, 8, 11, item.len / 2, item.len - 1] : [0];
  for (const n of steps) {
    const place = fitting(img, box, camera(p, item, item.at + Math.min(item.len - 1, Math.max(0, Math.floor(n)))), item.fit);
    x0 = Math.min(x0, (box.x - place.x) / place.s);
    y0 = Math.min(y0, (box.y - place.y) / place.s);
    x1 = Math.max(x1, (box.x + box.w - place.x) / place.s);
    y1 = Math.max(y1, (box.y + box.h - place.y) / place.s);
    most = Math.max(most, place.s);
  }
  const even = (n) => Math.floor(n / 2) * 2;
  const x = even(Math.max(0, x0 - 4));
  const y = even(Math.max(0, y0 - 4));
  return { x, y, w: Math.max(2, even(Math.min(media.w, x1 + 6) - x)), h: Math.max(2, even(Math.min(media.h, y1 + 6) - y)), scale: Math.min(1, most * 1.02) };
}

/** 흘러나오는 날것의 그림을 한 장 크기로 끊어 준다. 세 장이 쌓이면 쉬게 해서 메모리를 아낀다 */
class Frames {
  constructor(stream, size) {
    this.stream = stream;
    this.size = size;
    this.parts = [];
    this.have = 0;
    this.ready = [];
    this.over = false;
    this.wake = null;
    stream.on('data', (chunk) => this.take(chunk));
    for (const word of ['end', 'close', 'error']) stream.on(word, () => { this.over = true; this.ring(); });
  }

  ring() { const { wake } = this; this.wake = null; wake?.(); }

  take(chunk) {
    this.parts.push(chunk);
    this.have += chunk.length;
    if (this.have < this.size) return;
    const all = Buffer.concat(this.parts, this.have);
    let at = 0;
    for (; at + this.size <= all.length; at += this.size) this.ready.push(all.subarray(at, at + this.size));
    this.parts = at < all.length ? [all.subarray(at)] : [];
    this.have = all.length - at;
    if (this.ready.length > 2) this.stream.pause();
    this.ring();
  }

  /** 다음 장. 더 없으면 null */
  async next() {
    while (!this.ready.length && !this.over) await new Promise((resolve) => { this.wake = resolve; });
    const frame = this.ready.shift() ?? null;
    if (this.ready.length < 2 && this.stream.isPaused()) this.stream.resume();
    return frame;
  }
}

/** 조각 하나를 처음부터 끝까지 한 장씩 풀어 주는 것 */
class Reel {
  constructor(p, item, media, box, frames) {
    const part = region(p, item, media, box);
    this.part = part;
    this.w = Math.max(2, Math.round((part.w * part.scale) / 2) * 2);
    this.h = Math.max(2, Math.round((part.h * part.scale) / 2) * 2);
    this.canvas = createCanvas(this.w, this.h);
    this.media = media;
    this.at = -1;
    const matrix = media.hdr ? 'bt709' : media.matrix ?? 'bt709';
    const filter = [`${tame(media)}setpts=PTS/${item.speed}`, `fps=${p.fps}:start_time=0:round=near`, `crop=${part.w}:${part.h}:${part.x}:${part.y}`, `scale=${this.w}:${this.h}:flags=bicubic:in_color_matrix=${matrix}`, 'format=rgba'].join(',');
    this.child = spawnFfmpeg(['-ss', Math.max(0, item.in).toFixed(4), '-i', media.path, '-map', '0:v:0', '-an', '-sn', '-vf', filter, '-frames:v', String(frames), '-f', 'rawvideo', '-']);
    this.frames = new Frames(this.child.stdout, this.w * this.h * 4);
  }

  /** n번째 장. 원본이 모자라면 마지막 장을 그대로 쓴다 */
  async to(n) {
    let fresh = null;
    while (this.at < n) {
      const raw = await this.frames.next();
      this.at += 1;
      if (!raw) { this.at = n; break; }
      fresh = raw;
    }
    if (fresh) { toCanvas(fresh, this.w, this.h, this.canvas); this.some = true; }
    return this.some ? { image: this.canvas, w: this.media.w, h: this.media.h, part: this.part } : null;
  }

  close() {
    this.child.stdout.destroy();
    killTree(this.child);
  }
}

/**
 * @param parts 소리 계획
 * @param onStep(0~1, 말) 진행 상황
 * @returns {{ file, seconds, lufs }}
 */
export async function makeFilm({ project: p, parts, file, eyes, dir, onStep = () => {}, signal = null, quality = 'high' }) {
  const frames = total(p);
  if (!frames) throw new MediaError('타임라인이 비어 있습니다.', '화면 줄에 영상을 먼저 놓아 주세요.');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.mkdir(path.dirname(file), { recursive: true });
  for (const item of Object.values(p.items)) {
    const media = p.media[item.media];
    if (media && !media.lib) await fsp.access(media.path).catch(() => { throw new MediaError(`${media.name}이(가) 원래 자리에 없습니다.`, '파일을 옮겼다면 다시 넣어 주세요.'); });
  }
  onStep(0, '소리를 섞는 중');
  const sound = await mix({ parts, seconds: frames / p.fps, pathOf: (id) => p.media[id].path, dir, loud: p.loud, signal });

  const temp = path.join(dir, 'film.mp4');
  const fast = quality === 'fast';
  const encoder = spawnFfmpeg([
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${p.w}x${p.h}`, '-r', String(p.fps), '-i', '-', '-i', sound.file, '-map', '0:v', '-map', '1:a',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', fast ? 'veryfast' : 'medium', '-crf', fast ? '21' : '17', '-profile:v', 'high',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-y', temp,
  ], { input: true });
  encoder.stdout.resume();
  encoder.stdin.on('error', () => {});
  const reels = new Map();
  const stop = () => { for (const reel of reels.values()) reel.close(); reels.clear(); killTree(encoder); };
  signal?.addEventListener('abort', stop, { once: true });

  try {
    const stills = new Map();
    for (const media of Object.values(p.media)) if (media.kind === 'image' && Object.values(p.items).some((item) => item.media === media.id)) stills.set(media.id, await eyes.photo(media));
    const main = mainOf(p);
    const moving = Object.values(p.items).filter((item) => (item.lane === 'main' || item.lane === 'over') && item.media && p.media[item.media]?.kind === 'video')
      .map((item) => { // 다음 조각이 겹치며 들어오면 그만큼 더 튼다
        const next = item.lane === 'main' ? main.find((other) => other.at === end(item)) : null;
        const extra = next?.enter === 'dissolve' ? next.enterLen : 0;
        return { item, from: item.at, to: end(item) + extra };
      }).sort((a, b) => a.from - b.from);
    const canvas = createCanvas(p.w, p.h);
    const ctx = canvas.getContext('2d');
    const began = Date.now();
    for (let f = 0; f < frames; f += 1) {
      if (signal?.aborted) throw new MediaError('멈췄습니다.');
      const now = new Map();
      for (const { item, from, to } of moving) {
        if (from > f + 12) break;
        if (f >= to) { const old = reels.get(item.id); if (old) { old.close(); reels.delete(item.id); } continue; }
        if (!reels.has(item.id)) reels.set(item.id, new Reel(p, item, p.media[item.media], item.box ?? p.win, to - from)); // 조금 일찍 열어 두면 컷에서 기다리지 않는다
        if (f >= from) now.set(item.id, await reels.get(item.id).to(f - from));
      }
      draw(ctx, p, f, { scale: 1, canvas: createCanvas, frame: (item) => (p.media[item.media]?.kind === 'image' ? stills.get(item.media) : now.get(item.id)) ?? null, still: (id) => stills.get(id) ?? null });
      if (!encoder.stdin.write(Buffer.from(canvas.data()))) await new Promise((resolve) => { const go = () => { encoder.stdin.off('drain', go); encoder.off('close', go); resolve(); }; encoder.stdin.on('drain', go); encoder.on('close', go); });
      if (encoder.exitCode !== null) throw new MediaError('영상을 묶는 일이 멈췄습니다.', lastWords(encoder.words));
      if (f % 6 === 0) {
        const left = f > 30 ? ((Date.now() - began) / f) * (frames - f) / 1000 : null;
        onStep(f / frames, left === null ? '그리는 중' : left > 3 ? `${Math.ceil(left)}초쯤 남음` : '거의 다 됐습니다');
      }
    }
    encoder.stdin.end();
    const { code, words } = await encoder.done;
    if (code !== 0) throw new MediaError('완성본을 만들지 못했습니다.', lastWords(words));
    await fsp.rm(file, { force: true });
    await fsp.rename(temp, file).catch(async () => { await fsp.copyFile(temp, file); await fsp.rm(temp, { force: true }); }); // 다른 드라이브로는 옮기지 못해서 베낀다
    onStep(1, '');
    return { file, seconds: frames / p.fps, lufs: sound.lufs, peak: sound.peak };
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
    await fsp.rm(sound.file, { force: true });
  }
}
