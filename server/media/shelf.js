// 재료를 들이고 준비한다. 원본은 그 자리에 두고 읽기만 한다. 준비하는 것은 이 컴퓨터의 자료 폴더에 두고, 지워도 다시 만들 수 있다.
//   strip.jpg   시간 순서대로 붙인 작은 그림 (타임라인과 재료 칸)
//   peaks.bin   1초에 50칸, 소리의 크기
//   words.json  받아쓰기
//   proxy.mp4   미리보기에서 빨리 넘기려고 작게 줄인 영상
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { MediaError, ffmpeg, grab, inTime, kindOf, probe, soundArgs, tame } from './ffmpeg.js';

const HEAR = 16000;
const CHUNK = 600; // 한 번에 읽는 소리의 길이(초)
export const PEAKS = 50;
const PLAYS = new Set(['h264', 'vp8', 'vp9', 'av1']); // 브라우저가 원본을 바로 틀 수 있는 것

export class Shelf {
  /**
   * @param dir 준비한 파일을 두는 폴더
   * @param ear 받아쓰기
   * @param tell(media id, { strip?, peaks?, words?, proxy?, step?, note? }) 준비가 끝날 때마다 부른다
   */
  constructor({ dir, ear, tell = () => {} }) {
    this.dir = dir;
    this.ear = ear;
    this.tell = tell;
    this.known = new Map(); // key → { strip, peaks, words, proxy }
    this.line = Promise.resolve();
    this.slow = Promise.resolve();
    this.gone = new AbortController();
    this.sounds = new Map();
  }

  /** 같은 파일이면 같은 이름이 나온다. 파일이 바뀌면 달라진다 */
  async key(file) {
    const stat = await fsp.stat(file);
    return crypto.createHash('sha1').update(`${path.resolve(file)}|${stat.size}|${Math.round(stat.mtimeMs)}`).digest('hex').slice(0, 20);
  }

  folder(key) {
    return path.join(this.dir, key);
  }

  /** 파일을 살펴서 재료로 만든다. 준비는 시작만 하고 바로 돌려준다 */
  async take(file, id) {
    const kind = kindOf(file);
    if (!kind) throw new MediaError(`${path.basename(file)}은(는) 다룰 수 없는 종류의 파일입니다.`, '영상, 사진, 소리 파일을 넣어 주세요.');
    const info = await probe(file);
    const real = kind === 'video' && !info.hasVideo ? (info.hasAudio ? 'audio' : 'image') : kind;
    if (real === 'image') { // 세워 찍은 사진은 파일에 적힌 방향까지 따져야 크기를 안다
      const { loadImage } = await import('./canvas.js');
      const image = await loadImage(await fsp.readFile(file)).catch(() => null);
      if (!image) throw new MediaError(`${path.basename(file)}을(를) 사진으로 읽지 못했습니다.`, 'jpg나 png로 바꿔서 넣어 보세요.');
      Object.assign(info, { w: image.width, h: image.height });
    }
    const media = {
      id, kind: real, name: path.basename(file).normalize('NFC'), path: file, key: await this.key(file),
      dur: real === 'image' ? 0 : info.dur, w: info.w, h: info.h, fps: info.fps, hasAudio: info.hasAudio, codec: info.codec, matrix: info.matrix, ...(info.hdr ? { hdr: true } : {}),
    };
    if (real !== 'image' && !media.dur) throw new MediaError(`${media.name}의 길이를 읽지 못했습니다.`, '다른 형식(mp4)으로 바꿔서 넣어 보세요.');
    return media;
  }

  state(media) {
    if (!this.known.has(media.key)) this.known.set(media.key, {});
    return this.known.get(media.key);
  }

  /** 이미 준비한 것을 찾고, 없는 것을 만든다 */
  prepare(media, { proxy = true } = {}) {
    if (media.lib) return;
    if (media.hasAudio && !fs.existsSync(this.file(media, 'words.json'))) this.canHear(media).catch(() => {}); // 모델이 없다는 것은 기다리게 하지 않고 바로 알린다
    this.line = this.line.then(() => this.quick(media)).catch((error) => this.tell(media.id, { note: error.message }));
    if (proxy && media.kind === 'video') this.slow = this.slow.then(() => this.proxy(media)).catch((error) => this.tell(media.id, { note: error.message, step: null }));
  }

  /** 금방 끝나는 것: 필름띠, 파형, 받아쓰기 */
  async quick(media) {
    const dir = this.folder(media.key);
    const at = (name) => path.join(dir, name);
    const state = this.state(media);
    await fsp.mkdir(dir, { recursive: true });
    if (!fs.existsSync(media.path)) throw new MediaError(`${media.name}이(가) 원래 자리에 없습니다.`, '파일을 옮겼다면 다시 넣어 주세요.');

    if (media.kind === 'video') {
      const note = await fsp.readFile(at('strip.json'), 'utf8').then(JSON.parse, () => null);
      state.strip = note ?? await this.strip(media, at);
      this.tell(media.id, { strip: state.strip });
    }
    if (media.hasAudio) {
      const wanted = { peaks: !fs.existsSync(at('peaks.bin')), words: !fs.existsSync(at('words.json')) };
      if (wanted.words) wanted.words = await this.canHear(media);
      if (wanted.peaks || wanted.words) await this.listen(media, wanted, at);
      state.peaks = true;
      if (!state.words) state.words = await fsp.readFile(at('words.json'), 'utf8').then(JSON.parse, () => null);
      this.tell(media.id, { peaks: true, ...(state.words ? { words: state.words, hearing: null } : {}) });
    }
  }

  /** 받아쓸 수 있는가. 모델이 없으면 조용히 건너뛰고, 모델을 받은 다음 다시 부른다 */
  async canHear(media) {
    const why = !(await this.ear.can()) ? 'none' : !(await this.ear.ready()) ? 'model' : '';
    if (why && !this.state(media).words) this.tell(media.id, { hearing: why });
    return !why;
  }

  /** 소리를 읽어 파형을 그리고 말을 받아 적는다. 두 시간짜리도 메모리를 조금만 쓰게 10분씩 끊어서 한다 */
  async listen(media, { peaks: draw, words: write }, at) {
    const graph = [];
    const words = [];
    const lines = [];
    if (write) this.tell(media.id, { hearing: 0 });
    for (let from = 0; from < Math.max(0.1, media.dur - 0.05);) {
      const raw = await grab(['-ss', from.toFixed(3), '-t', String(CHUNK + 20), '-i', media.path, '-vn', '-ac', '1', '-ar', String(HEAR), '-af', inTime(HEAR), '-f', 'f32le', '-'], '소리를 읽는', { signal: this.gone.signal });
      if (raw.length < 4) break;
      const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - (raw.length % 4)));
      const cut = all.length > CHUNK * HEAR ? quietest(all, (CHUNK - 20) * HEAR, all.length) : all.length;
      const part = all.slice(0, cut);
      if (draw) graph.push(peaksOf(part));
      if (write) {
        let last = -1;
        const got = await this.ear.hear(part, { onStep: (step) => { const now = Math.min(1, (from + (step * part.length) / HEAR) / media.dur); if (now - last > 0.02 || now === 1) { last = now; this.tell(media.id, { hearing: now }); } } });
        const later = (one) => ({ ...one, from: one.from + from, to: one.to + from });
        words.push(...got.words.map(later));
        lines.push(...got.lines.map(later));
      }
      from += cut / HEAR;
      if (cut === all.length) break;
    }
    if (draw) { await fsp.writeFile(at('peaks.bin'), Buffer.concat(graph)); this.state(media).peaks = true; this.tell(media.id, { peaks: true }); }
    if (write) { await fsp.writeFile(at('words.json'), JSON.stringify({ words, lines })); this.state(media).words = { words, lines }; }
  }

  async strip(media, at) {
    const step = Math.max(0.5, Math.ceil(media.dur / 240 * 2) / 2);
    const count = Math.max(1, Math.floor((media.dur - step / 2) / step) + 1); // 끝자락은 그림이 나오지 않아 검은 칸이 될 수 있어서 뺀다
    const cols = Math.min(20, count);
    const rows = Math.ceil(count / cols);
    const high = 90;
    const wide = Math.max(2, Math.round((media.w / media.h) * high / 2) * 2);
    // 긴 영상은 열쇠 장면만 풀어서 훑는다. 마지막 열쇠 장면 뒤로는 그림이 없어서, 그 장면을 끝까지 늘려 검은 칸을 막는다
    const fast = media.dur > 180 ? ['-skip_frame', 'nokey'] : [];
    const draw = (extra) => ffmpeg([...extra, '-i', media.path, '-an', '-vf', `tpad=stop_mode=clone:stop_duration=${Math.ceil(step * 2 + 12)},fps=1/${step}:start_time=0:round=near,scale=${wide}:${high}:flags=area,tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '5', '-y', at('strip.jpg')], '작은 그림을 만드는', { signal: this.gone.signal });
    await draw(fast).catch((error) => { if (!fast.length) throw error; return draw([]); });
    const note = { step, count, cols, rows, w: wide, h: high };
    await fsp.writeFile(at('strip.json'), JSON.stringify(note));
    return note;
  }

  async words(media) {
    const state = this.state(media);
    if (!state.words) state.words = await fsp.readFile(path.join(this.folder(media.key), 'words.json'), 'utf8').then(JSON.parse, () => null);
    return state.words;
  }

  /** 사람이나 AI가 고친 받아쓰기를 저장한다 */
  async saveWords(media, words) {
    this.state(media).words = words;
    await fsp.mkdir(this.folder(media.key), { recursive: true });
    await fsp.writeFile(path.join(this.folder(media.key), 'words.json'), JSON.stringify(words));
  }

  async proxy(media) {
    const target = path.join(this.folder(media.key), 'proxy.mp4');
    const state = this.state(media);
    if (!fs.existsSync(target)) {
      await fsp.mkdir(path.dirname(target), { recursive: true });
      const temp = `${target}.part.mp4`;
      const size = media.w >= media.h ? 'scale=-2:min(540\\,ih)' : 'scale=min(540\\,iw):-2';
      let last = 0;
      this.tell(media.id, { step: 0 });
      await ffmpeg(['-i', media.path, '-map', '0:v:0', '-map', '0:a:0?', '-vf', `${tame(media)}${size}:flags=fast_bilinear,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'fastdecode', '-crf', '27', '-g', '12', '-bf', '0', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', '-y', temp], '미리보기용 영상을 만드는', {
        signal: this.gone.signal,
        onTime: (seconds) => { const step = Math.min(1, seconds / media.dur); if (step - last > 0.02) { last = step; this.tell(media.id, { step }); } },
      });
      await fsp.rename(temp, target);
    }
    state.proxy = true;
    this.tell(media.id, { proxy: true, step: null });
  }

  /** 화면이 틀 파일. 줄인 영상이 있으면 그것을, 없으면 원본을 준다 */
  playable(media) {
    const proxy = path.join(this.folder(media.key), 'proxy.mp4');
    if (this.state(media).proxy || fs.existsSync(proxy)) return proxy;
    return PLAYS.has(media.codec) || media.kind !== 'video' ? media.path : null;
  }

  /** 파형. 1초에 50칸, 0~255 */
  async peaks(media) {
    const state = this.state(media);
    state.graph ??= await fsp.readFile(path.join(this.folder(media.key), 'peaks.bin')).catch(() => null);
    return state.graph;
  }

  /** 프로젝트 목록에 쓸 작은 그림 한 장 */
  async still(key, seconds) {
    try {
      const { step, count, cols, w, h } = JSON.parse(await fsp.readFile(path.join(this.folder(key), 'strip.json'), 'utf8'));
      const { createCanvas, loadImage } = await import('./canvas.js');
      const sheet = await loadImage(path.join(this.folder(key), 'strip.jpg'));
      const k = Math.min(count - 1, Math.max(0, Math.round(seconds / step)));
      const cell = createCanvas(w, h);
      cell.getContext('2d').drawImage(sheet, (k % cols) * w, Math.floor(k / cols) * h, w, h, 0, 0, w, h);
      return await cell.encode('jpeg', 82);
    } catch {
      return null;
    }
  }

  file(media, name) {
    return path.join(this.folder(media.key), name);
  }

  /** 원본의 한 구간을 소리 파일(48kHz 스테레오 flac)로. 빠르기를 바꿔도 목소리의 높이는 그대로다 */
  async sound(media, from, to, speed = 1) {
    const a = Math.max(0, from);
    const b = Math.min(media.dur || 1e9, to + 0.05);
    const name = `s_${a.toFixed(3)}_${b.toFixed(3)}${speed === 1 ? '' : `_${speed}`}.flac`;
    const file = path.join(this.folder(media.key), 'sound', name);
    if (!this.sounds.has(file)) this.sounds.set(file, (async () => {
      if (!fs.existsSync(file)) {
        await fsp.mkdir(path.dirname(file), { recursive: true });
        const temp = `${file}.${crypto.randomBytes(3).toString('hex')}.flac`;
        await ffmpeg([...soundArgs(media.path, a, b - a, speed), '-c:a', 'flac', '-sample_fmt', 's16', '-compression_level', '2', '-y', temp], '소리를 꺼내는');
        await fsp.rename(temp, file);
      }
      return { file };
    })().catch((error) => { this.sounds.delete(file); throw error; }));
    return this.sounds.get(file);
  }

  /** 미리 들으려고 꺼내 둔 소리는 며칠 지나면 치운다. 다시 필요하면 그때 또 꺼낸다 */
  async tidy(days = 2) {
    for (const key of await fsp.readdir(this.dir).catch(() => [])) {
      const folder = path.join(this.dir, key, 'sound');
      const stat = await fsp.stat(folder).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > days * 86400000) await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
    }
  }

  close() {
    this.gone.abort();
    this.ear.close();
  }
}

/** 끊어도 말이 잘리지 않을 만큼 조용한 자리. 파형의 한 칸(1/50초)에 맞춘다 */
function quietest(samples, from, to) {
  const step = HEAR / PEAKS;
  const wide = 20; // 0.4초
  let best = Math.floor(to / step) * step;
  let low = Infinity;
  const loud = [];
  for (let i = Math.floor(from / step); (i + 1) * step <= to; i += 1) { let sum = 0; for (let k = i * step; k < (i + 1) * step; k += 1) sum += samples[k] * samples[k]; loud.push([i, sum]); }
  for (let i = 0; i + wide <= loud.length; i += 5) { let sum = 0; for (let k = 0; k < wide; k += 1) sum += loud[i + k][1]; if (sum < low) { low = sum; best = (loud[i][0] + wide / 2) * step; } }
  return best;
}

/** 1초에 50칸. 작은 소리도 보이게 데시벨로 바꿔 0~255로 적는다 */
export function peaksOf(samples, rate = HEAR) {
  const step = rate / PEAKS;
  const out = Buffer.alloc(Math.ceil(samples.length / step));
  for (let i = 0; i < out.length; i += 1) {
    let top = 0;
    const stop = Math.min(samples.length, Math.floor((i + 1) * step));
    for (let k = Math.floor(i * step); k < stop; k += 1) { const v = Math.abs(samples[k]); if (v > top) top = v; }
    out[i] = Math.round(Math.max(0, Math.min(1, 1 + (20 * Math.log10(top + 1e-6)) / 48)) * 255);
  }
  return out;
}
