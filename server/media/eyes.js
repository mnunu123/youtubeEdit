// AI와 사람에게 보여 줄 정지 화면을 뽑는다. 원본의 한 장면, 지금 편집된 화면, 여러 장을 모은 그림.
import fs from 'node:fs';
import { draw } from '../../shared/compose.js';
import { clock, minutes, toFrames } from '../../shared/project.js';
import { createCanvas, loadImage, toCanvas } from './canvas.js';
import { grab, tame } from './ffmpeg.js';

const KEEP = 160;

export class Eyes {
  constructor({ shelf }) {
    this.shelf = shelf;
    this.seen = new Map();
    this.photos = new Map();
  }

  /** 원본의 한 순간. 높이 high로 줄여서 준다 */
  async frame(media, seconds, high = 540) {
    if (media.kind === 'image') return this.photo(media);
    const at = Math.max(0, Math.min(Math.max(0, (media.dur || 0) - 0.05), seconds));
    const h = Math.min(high, media.h || high);
    const name = `${media.key}|${at.toFixed(2)}|${h}`;
    if (this.seen.has(name)) {
      const kept = this.seen.get(name);
      this.seen.delete(name);
      this.seen.set(name, kept);
      return kept;
    }
    const work = (async () => {
      const proxy = this.shelf.file(media, 'proxy.mp4');
      const small = h <= 540 && fs.existsSync(proxy);
      const w = Math.max(2, Math.round((media.w / media.h) * h));
      const filter = small ? `scale=${w}:${h}` : `${tame(media)}scale=${w}:${h}:in_color_matrix=${media.matrix === 'bt2020' ? 'bt2020' : media.matrix ?? 'auto'}`;
      const raw = await grab(['-ss', at.toFixed(3), '-i', small ? proxy : media.path, '-an', '-frames:v', '1', '-vf', `${filter},format=rgba`, '-f', 'rawvideo', '-'], '한 장면을 꺼내는');
      if (raw.length < w * h * 4) return null;
      return { image: toCanvas(raw, w, h), w, h };
    })().catch(() => null);
    this.seen.set(name, work);
    if (this.seen.size > KEEP) this.seen.delete(this.seen.keys().next().value);
    return work;
  }

  async photo(media) {
    if (!this.photos.has(media.key)) this.photos.set(media.key, loadImage(await fs.promises.readFile(media.path)).then((image) => ({ image, w: image.width, h: image.height }), () => null));
    return this.photos.get(media.key);
  }

  /** 편집된 화면의 f번째 장을 작게 그린다 */
  async shot(p, f, width = 270) {
    const scale = width / p.w;
    const canvas = createCanvas(width, Math.round(p.h * scale));
    const need = new Map();
    const stills = new Map();
    const pass = async (ctx, dry) => {
      const waits = [];
      draw(ctx, p, f, {
        scale,
        canvas: createCanvas,
        frame: (item, seconds) => {
          const name = `${item.media}|${seconds.toFixed(3)}`;
          if (dry && !need.has(name)) waits.push(this.frame(p.media[item.media], seconds, 720).then((img) => need.set(name, img)));
          return need.get(name) ?? null;
        },
        still: (id) => {
          if (dry && p.media[id] && !stills.has(id)) waits.push(this.photo(p.media[id]).then((img) => stills.set(id, img)));
          return stills.get(id) ?? null;
        },
      });
      await Promise.all(waits);
    };
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    await pass(ctx, true); // 먼저 한 번 그려 보며 무엇이 필요한지 알아내고, 다 모이면 다시 그린다
    await pass(ctx, false);
    return canvas;
  }

  /** 편집된 화면 여러 장을 한 그림으로. 장마다 시각을 적는다 */
  async sheet(p, frames) {
    const list = frames.slice(0, 16);
    const tall = p.h > p.w;
    const cols = tall ? Math.min(list.length, list.length <= 5 ? 5 : list.length <= 12 ? 6 : 8) : Math.min(list.length, list.length <= 4 ? 2 : 3);
    const wide = tall ? Math.round(1500 / Math.max(4, cols)) : Math.round(1500 / Math.max(2, cols));
    const cells = [];
    for (let i = 0; i < list.length; i += 4) cells.push(...await Promise.all(list.slice(i, i + 4).map((f) => this.shot(p, f, wide))));
    return this.gather(cells, list.map((f) => clock(p, f)), cols);
  }

  /** 원본의 여러 순간을 한 그림으로 */
  async sources(media, times) {
    const list = times.slice(0, 24);
    const cols = Math.min(list.length, list.length <= 4 ? 2 : list.length <= 9 ? 3 : 4);
    const wide = Math.round(1500 / cols);
    const cells = [];
    for (let i = 0; i < list.length; i += 4) cells.push(...await Promise.all(list.slice(i, i + 4).map(async (t) => {
      const img = await this.frame(media, t, Math.min(540, Math.round((wide / media.w) * media.h)));
      const canvas = createCanvas(wide, Math.round((wide / Math.max(1, media.w)) * media.h) || wide);
      if (img) canvas.getContext('2d').drawImage(img.image, 0, 0, canvas.width, canvas.height);
      return canvas;
    })));
    return this.gather(cells, list.map((t) => `${t.toFixed(1)}초`), cols);
  }

  /** 원본 전체를 훑는 그림. 이미 만들어 둔 필름띠에서 골라 온다 */
  async skim(media, { from = 0, to = media.dur, count = 40 } = {}) {
    const strip = this.shelf.state(media).strip;
    if (!strip) return null;
    const sheet = await loadImage(await fs.promises.readFile(this.shelf.file(media, 'strip.jpg')));
    const n = Math.min(count, 60, Math.max(1, Math.floor((to - from) / strip.step)));
    const cols = 10;
    const cell = { w: 150, h: Math.round((150 / strip.w) * strip.h) };
    const cells = [];
    const names = [];
    for (let i = 0; i < n; i += 1) {
      const t = from + ((to - from) * (i + 0.5)) / n;
      const k = Math.min(strip.count - 1, Math.max(0, Math.round(t / strip.step)));
      const canvas = createCanvas(cell.w, cell.h);
      canvas.getContext('2d').drawImage(sheet, (k % strip.cols) * strip.w, Math.floor(k / strip.cols) * strip.h, strip.w, strip.h, 0, 0, cell.w, cell.h);
      cells.push(canvas);
      names.push(media.dur > 600 ? minutes(k * strip.step) : `${(k * strip.step).toFixed(1)}`);
    }
    return this.gather(cells, names, cols, 15);
  }

  gather(cells, names, cols, size = 22) {
    if (!cells.length) return null;
    const gap = 6;
    const [w, h] = [cells[0].width, cells[0].height];
    const rows = Math.ceil(cells.length / cols);
    const bar = size + 8;
    const canvas = createCanvas(cols * (w + gap) - gap, rows * (h + bar + gap) - gap);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#3A3E3C';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = `700 ${size}px Pretendard`;
    ctx.textBaseline = 'middle';
    cells.forEach((cell, i) => {
      const x = (i % cols) * (w + gap);
      const y = Math.floor(i / cols) * (h + bar + gap);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(names[i], x + 4, y + bar / 2 + 1);
      ctx.drawImage(cell, x, y + bar);
    });
    return canvas.toBuffer('image/jpeg', 84);
  }
}

/** 고르게 나눈 순간들 */
export function spread(p, from, to, count) {
  const a = toFrames(p, from);
  const b = Math.max(a + 1, toFrames(p, to));
  const n = Math.min(count, b - a);
  return Array.from({ length: n }, (_, i) => Math.floor(a + ((b - a) * (i + 0.5)) / n));
}
