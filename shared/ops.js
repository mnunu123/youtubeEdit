// 편집 연산. 프로젝트와 연산을 받아 새 프로젝트를 돌려준다. 받은 것은 고치지 않는다.
// 서버가 먼저 해 보고, 같은 연산을 화면에도 보내서 화면도 똑같이 한다. 그래서 여기에는 때마다 달라지는 값(시각, 난수)이 없어야 한다.
//
// 화면 줄(main)은 빈틈없이 붙는다. 가운데에 끼우면 뒤가 밀리고, 빼면 당겨진다.
// link가 켜져 있으면 그 위의 자막, 그래픽, 소리도 함께 밀리고 당겨진다.
import { FRAMES, LANES, audible, end, isSound, isVideo, mainOf, onLane, sourceEnd, total } from './project.js';

export class OpError extends Error {}
const stop = (text) => { throw new OpError(text); };

const round = (n, k = 1000) => Math.round(n * k) / k;
const num = (value, fallback, low = -Infinity, high = Infinity) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;
};
const HEX = /^#[0-9a-f]{6}$/i;
const color = (value, fallback = '') => (HEX.test(String(value ?? '')) ? String(value).toUpperCase() : fallback);
const text = (value, max = 300) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').slice(0, max);

// 값 다듬기 --------------------------------------------------------------------

const cam = (value, base = { zoom: 1, x: 0.5, y: 0.5 }) => ({ zoom: round(num(value?.zoom, base.zoom, 0.2, 8)), x: round(num(value?.x, base.x, 0, 1)), y: round(num(value?.y, base.y, 0, 1)) });
const rect = (value) => (value ? { x: round(num(value.x, 0, -4000, 4000), 10), y: round(num(value.y, 0, -4000, 4000), 10), w: round(num(value.w, 100, 1, 8000), 10), h: round(num(value.h, 100, 1, 8000), 10), r: round(num(value.r, 0, 0, 2000), 10) } : null);
const point = (value) => (value ? { x: round(num(value.x, 0, -4000, 4000), 10), y: round(num(value.y, 0, -4000, 4000), 10) } : null);
const oneOf = (list) => (value) => (list.includes(value) ? value : list[0]);

export const FITS = ['cover', 'contain', 'blur'];
export const EFFECTS = ['', 'punch', 'shake'];
export const ENTERS = ['', 'dissolve', 'flash', 'black'];
export const ANIMS = ['', 'fade', 'pop', 'rise', 'type', 'wipe'];
export const DRAWS = ['box', 'circle', 'arrow', 'line', 'text', 'image', 'dim', 'screen', 'mosaic'];

const LOOK = {
  media: (v) => (v ? String(v) : ''),
  in: (v) => round(num(v, 0, 0, 1e6)),
  speed: (v) => round(num(v, 1, 0.1, 10)),
  volume: (v) => round(num(v, 0, -60, 24), 10),
  mute: Boolean,
  fadeIn: (v) => Math.round(num(v, 0, 0, 9000)),
  fadeOut: (v) => Math.round(num(v, 0, 0, 9000)),
  cam: (v) => cam(v),
  camTo: (v) => (v ? cam(v) : null),
  fit: oneOf(FITS),
  fx: oneOf(EFFECTS),
  enter: oneOf(ENTERS),
  enterLen: (v) => Math.round(num(v, 8, 1, 90)),
  tone: (v) => (v ? { bright: round(num(v.bright, 1, 0, 3)), contrast: round(num(v.contrast, 1, 0, 3)), sat: round(num(v.sat, 1, 0, 3)) } : null),
  box: rect,
  color: (v) => color(v, ''),
  note: (v) => text(v, 120),
  full: Boolean,
  duck: (v) => v !== false,
  text: (v) => text(v),
  kind: String,
  who: (v) => text(v, 20),
  tag: (v) => text(v, 20),
  marks: (v) => (Array.isArray(v) ? v.slice(0, 8).map((m) => ({ text: text(m?.text, 60), color: color(m?.color, '#FFCC00') })).filter((m) => m.text) : []),
  pos: point,
  size: (v) => (v ? Math.round(num(v, 68, 12, 400)) : null),
  anim: oneOf(ANIMS),
  lines: (v) => (Array.isArray(v) ? v.slice(0, 3).map((line) => ({ text: text(line?.text, 60), ...(color(line?.color) ? { color: color(line.color) } : {}), ...(Number(line?.size) ? { size: Math.round(num(line.size, 90, 12, 400)) } : {}) })) : []),
  rect,
  to: point,
  width: (v) => round(num(v, 8, 1, 200), 10),
  alpha: (v) => round(num(v, 1, 0, 1)),
  dim: (v) => round(num(v, 0, 0, 1)),
  font: (v) => text(v, 40),
};
const VIDEO = ['media', 'in', 'speed', 'volume', 'mute', 'fadeIn', 'fadeOut', 'cam', 'camTo', 'fit', 'fx', 'enter', 'enterLen', 'tone', 'color', 'note'];
const FIELDS = {
  main: VIDEO,
  over: [...VIDEO, 'box', 'alpha'],
  caption: ['text', 'kind', 'who', 'tag', 'marks', 'pos', 'size', 'color', 'anim', 'font', 'note'],
  title: ['lines', 'full', 'anim', 'note'],
  graphic: ['kind', 'rect', 'to', 'color', 'width', 'text', 'size', 'media', 'alpha', 'dim', 'anim', 'full', 'font', 'note'],
  voice: ['media', 'in', 'speed', 'volume', 'mute', 'fadeIn', 'fadeOut', 'note'],
  sfx: ['media', 'in', 'speed', 'volume', 'mute', 'fadeIn', 'fadeOut', 'note'],
  music: ['media', 'in', 'speed', 'volume', 'mute', 'fadeIn', 'fadeOut', 'full', 'duck', 'note'],
};
const START = {
  main: { media: '', in: 0, speed: 1, volume: 0, mute: false, fadeIn: 0, fadeOut: 0, cam: { zoom: 1, x: 0.5, y: 0.5 }, camTo: null, fit: 'cover', fx: '', enter: '', enterLen: 8, tone: null, color: '', note: '' },
  caption: { text: '', kind: 'talk', who: '', tag: '', marks: [], pos: null, size: null, color: '', anim: '', font: '', note: '' },
  title: { lines: [], full: true, anim: '', note: '' },
  graphic: { kind: 'box', rect: null, to: null, color: '#FFA60E', width: 10, text: '', size: null, media: '', alpha: 1, dim: 0, anim: '', full: false, font: '', note: '' },
  voice: { media: '', in: 0, speed: 1, volume: 0, mute: false, fadeIn: 0, fadeOut: 0, note: '' },
};
START.over = { ...START.main, mute: true, box: null, alpha: 1 };
START.sfx = START.voice;
START.music = { ...START.voice, volume: -12, fadeIn: 0, fadeOut: 15, full: false, duck: true };

const KINDS = { caption: ['talk', 'tell'], graphic: DRAWS };
function clean(lane, patch) {
  const out = {};
  for (const key of FIELDS[lane]) {
    if (!(key in patch) || patch[key] === undefined) continue;
    out[key] = LOOK[key](patch[key]);
    if (key === 'kind' && !KINDS[lane]?.includes(out.kind)) out.kind = KINDS[lane]?.[0] ?? '';
  }
  return out;
}

// 초안 -----------------------------------------------------------------------

const put = (d, item) => { d.items[item.id] = item; return item; };
const drop = (d, id) => { delete d.items[id]; };
const get = (d, id) => d.items[id] ?? stop(`${id}는 없는 조각입니다. 지워졌거나 번호가 바뀌었는지 확인하세요.`);

function nextId(d, lane) {
  const { key } = LANES[lane];
  d.seq[key] = (d.seq[key] ?? 0) + 1;
  return `${key}${d.seq[key]}`;
}

/** 원본에 있는 만큼만 쓰게 자른다 */
function fitSource(d, item) {
  const media = d.media[item.media];
  if (!media || media.kind === 'image' || !media.dur) return item;
  const start = Math.min(item.in ?? 0, Math.max(0, media.dur - 0.04));
  const most = Math.max(1, Math.floor(((media.dur - start) / (item.speed ?? 1)) * d.fps + 0.02));
  return start === item.in && item.len <= most ? item : { ...item, in: round(start), len: Math.min(item.len, most) };
}

function make(d, lane, raw, by) {
  if (!LANES[lane]) stop(`없는 줄입니다: ${lane}`);
  const base = { ...START[lane], ...clean(lane, raw) };
  if (base.media && !d.media[base.media]) stop(`재료 ${base.media}가 없습니다.`);
  if (isSound(lane) && !base.media) stop('소리에는 재료가 있어야 합니다.');
  if (lane === 'over' && !base.media && !base.color) stop('덧화면에는 영상이나 사진이 있어야 합니다.');
  const len = Math.max(1, isSound(lane) ? round(num(raw.len, 30, 1), 100) : Math.round(num(raw.len, 30, 1)));
  const place = Math.max(0, isSound(lane) ? round(num(raw.at, 0), 100) : Math.round(num(raw.at, 0)));
  const id = raw.id && !d.items[raw.id] ? String(raw.id) : nextId(d, lane);
  const count = Number(id.slice(1));
  if (count > (d.seq[LANES[lane].key] ?? 0)) d.seq[LANES[lane].key] = count;
  return fitSource(d, { id, lane, at: place, len, ...base, by: by ?? '' });
}

// 밀기와 당기기 -----------------------------------------------------------------
// 화면 줄이 아닌 것들만 옮긴다. 처음부터 끝까지 떠 있는 것(full)은 settle이 다시 맞춘다.

const loose = (d) => Object.values(d.items).filter((item) => item.lane !== 'main' && !item.full);

/** at에 len장이 끼어든다 */
function openTime(d, place, len) {
  if (!d.link || len <= 0) return;
  for (const item of loose(d)) if (item.at >= place - 0.01) put(d, { ...item, at: round(item.at + len, 100) });
}

/**
 * from부터 to까지가 사라진다
 * @returns 함께 지워진 것들의 번호
 */
function closeTime(d, from, to) {
  const gone = [];
  const cut = to - from;
  if (!d.link || cut <= 0) return gone;
  for (const item of loose(d)) {
    const a = item.at;
    const b = end(item);
    if (b <= from + 0.01) continue;
    if (a >= to - 0.01) { put(d, { ...item, at: round(a - cut, 100) }); continue; }
    if (a >= from - 0.01 && b <= to + 0.01) { drop(d, item.id); gone.push(item.id); continue; }
    if (isSound(item.lane)) { // 걸쳐 있는 소리는 자르지 않는다. 안에서 시작한 것만 당긴다
      if (a >= from) put(d, { ...item, at: from });
      continue;
    }
    if (a >= from) { // 안에서 시작해서 뒤로 이어진다
      const lost = to - a;
      put(d, { ...item, at: from, len: Math.round(item.len - lost), ...(item.lane === 'over' ? { in: round(item.in + (lost / d.fps) * item.speed) } : {}) });
    } else put(d, { ...item, len: Math.round(item.len - (Math.min(b, to) - from)) });
  }
  return gone;
}

/** 화면 줄을 처음부터 다시 붙이고, 처음부터 끝까지 떠 있는 것의 길이를 맞춘다 */
function settle(d) {
  let place = 0;
  for (const clip of mainOf(d)) {
    if (clip.at !== place) put(d, { ...clip, at: place });
    place += clip.len;
  }
  const whole = Math.max(1, total(d));
  for (const item of Object.values(d.items)) {
    if (item.full) {
      let next = item.at === 0 && item.len === whole ? item : { ...item, at: 0, len: whole };
      if (isSound(item.lane)) next = fitSource(d, next);
      if (next !== item) put(d, next);
    } else if (item.len < 1) drop(d, item.id);
  }
}

// 연산 -----------------------------------------------------------------------

const OPS = {
  /** 화면 줄에 끼운다. index가 없으면 맨 끝 */
  'main.insert': (d, { clips = [], index = null, by }) => {
    const list = mainOf(d);
    const spot = index === null || index === undefined ? list.length : Math.round(num(index, list.length, 0, list.length));
    const start = spot < list.length ? list[spot].at : list.length ? end(list.at(-1)) : 0;
    const made = clips.map((clip) => make(d, 'main', clip, by));
    const len = made.reduce((sum, clip) => sum + clip.len, 0);
    if (spot < list.length) openTime(d, start, len);
    for (const clip of list.slice(spot)) put(d, { ...clip, at: clip.at + len });
    let place = start;
    for (const clip of made) { put(d, { ...clip, at: place }); place += clip.len; }
    return { ids: made.map((clip) => clip.id) };
  },

  /** 앞(head)과 뒤(tail)를 몇 장 자른다. 음수면 그만큼 늘린다 */
  'main.trim': (d, { id, head = 0, tail = 0, by }) => {
    let clip = get(d, id);
    if (clip.lane !== 'main') stop(`${id}는 화면 줄의 조각이 아닙니다.`);
    const media = d.media[clip.media];
    const endless = !media || media.kind === 'image';
    let h = Math.round(num(head, 0));
    let t = Math.round(num(tail, 0));
    if (!endless) {
      h = Math.max(h, -Math.floor((clip.in / clip.speed) * d.fps + 0.02));
      if (media.dur) t = Math.max(t, -Math.max(0, Math.floor(((media.dur - sourceEnd(d, clip)) / clip.speed) * d.fps + 0.02)));
    }
    if (clip.len - h - t < 1) stop(`${id}의 길이보다 많이 자를 수 없습니다. 지우려면 remove를 쓰세요.`);
    const gone = [];
    if (t > 0) gone.push(...closeTime(d, end(clip) - t, end(clip)));
    if (t < 0) openTime(d, end(clip), -t);
    if (h > 0) gone.push(...closeTime(d, clip.at, clip.at + h));
    if (h < 0) openTime(d, clip.at, -h);
    const later = mainOf(d).filter((other) => other.at > clip.at);
    clip = put(d, { ...clip, len: clip.len - h - t, in: endless ? clip.in : round(clip.in + (h / d.fps) * clip.speed), by: by ?? clip.by });
    for (const other of later) put(d, { ...other, at: other.at - h - t });
    return { ids: [id], gone };
  },

  /** 완성본의 at번째 장에서 둘로 나눈다 */
  split: (d, { id, at: place, by }) => {
    const item = get(d, id);
    const cut = isSound(item.lane) ? round(num(place, 0), 100) : Math.round(num(place, 0));
    const first = cut - item.at;
    if (first < 1 || item.len - first < 1) stop(`${id}는 ${(item.at / d.fps).toFixed(2)}~${(end(item) / d.fps).toFixed(2)}초에 있습니다. 그 안쪽에서만 나눌 수 있습니다.`);
    const next = nextId(d, item.lane);
    const moves = isSound(item.lane) || isVideo(item.lane);
    const half = item.camTo ? { zoom: item.cam.zoom + ((item.camTo.zoom - item.cam.zoom) * first) / item.len, x: item.cam.x + ((item.camTo.x - item.cam.x) * first) / item.len, y: item.cam.y + ((item.camTo.y - item.cam.y) * first) / item.len } : null;
    put(d, { ...item, len: isSound(item.lane) ? round(first, 100) : first, full: item.full ? false : item.full, ...(moves ? { fadeOut: 0 } : {}), ...(half ? { camTo: cam(half) } : {}), by: by ?? item.by });
    put(d, { ...item, id: next, at: cut, len: isSound(item.lane) ? round(item.len - first, 100) : item.len - first, full: item.full ? false : item.full, ...(moves ? { fadeIn: 0, in: d.media[item.media]?.kind === 'image' ? 0 : round(item.in + (first / d.fps) * item.speed) } : {}), ...(isVideo(item.lane) ? { enter: '' } : {}), ...(half ? { cam: cam(half) } : {}), by: by ?? item.by });
    return { ids: [id, next] };
  },

  /** 화면 줄의 순서를 바꾼다. 그 위에 놓인 것들도 함께 간다 */
  'main.move': (d, { id, to, by }) => {
    const clip = get(d, id);
    if (clip.lane !== 'main') stop(`${id}는 화면 줄의 조각이 아닙니다.`);
    const list = mainOf(d);
    const from = list.findIndex((other) => other.id === id);
    const spot = Math.round(num(to, from, 0, list.length - 1));
    if (spot === from) return { ids: [id] };
    const riders = d.link ? loose(d).filter((item) => item.at >= clip.at && item.at < end(clip)) : [];
    const riding = new Set(riders.map((item) => item.id));
    const order = list.filter((other) => other.id !== id);
    order.splice(spot, 0, clip);
    const before = Object.fromEntries(list.map((other) => [other.id, other.at]));
    let place = 0;
    const after = {};
    for (const other of order) { after[other.id] = place; place += other.len; }
    if (d.link) {
      for (const item of loose(d)) {
        const under = riding.has(item.id) ? clip : list.find((other) => item.at >= other.at && item.at < end(other));
        if (under) put(d, { ...item, at: round(item.at + after[under.id] - before[under.id], 100) });
      }
    }
    for (const other of order) put(d, { ...other, at: after[other.id], ...(other.id === id ? { by: by ?? other.by } : {}) });
    return { ids: [id, ...riding] };
  },

  /** 화면 줄 조각의 원본을 바꾼다. 길이를 따로 주지 않으면 자리는 그대로 둔다 */
  'main.replace': (d, { id, clip: raw = {}, by }) => {
    const old = get(d, id);
    if (old.lane !== 'main') stop(`${id}는 화면 줄의 조각이 아닙니다.`);
    const next = make(d, 'main', { ...old, camTo: null, cam: { zoom: 1, x: 0.5, y: 0.5 }, ...raw, id: undefined, len: raw.len ?? old.len }, by);
    const diff = next.len - old.len;
    if (diff > 0) openTime(d, end(old), diff);
    const gone = diff < 0 ? closeTime(d, end(old) + diff, end(old)) : [];
    for (const other of mainOf(d)) if (other.at > old.at) put(d, { ...other, at: other.at + diff });
    put(d, { ...next, id, at: old.at });
    d.seq.c -= 1; // make가 새 번호를 썼지만 옛 번호를 그대로 쓴다
    return { ids: [id], gone };
  },

  /** 완성본의 from부터 to까지를 통째로 들어낸다 */
  'time.cut': (d, { from, to, by }) => {
    const a = Math.max(0, Math.round(num(from, 0)));
    const b = Math.min(total(d), Math.round(num(to, 0)));
    if (b - a < 1) stop('들어낼 구간이 없습니다.');
    const kept = [];
    let place = 0;
    for (const clip of mainOf(d)) {
      const [s, e] = [clip.at, end(clip)];
      const still = d.media[clip.media]?.kind === 'image' || !clip.media;
      const piece = (start, stopAt, id) => ({ ...clip, id, len: stopAt - start, in: still ? clip.in : round(clip.in + ((start - s) / d.fps) * clip.speed), ...(start > s || stopAt < e ? { by: by ?? clip.by } : {}) });
      const parts = [];
      if (s < a) parts.push([s, Math.min(e, a)]);
      if (e > b) parts.push([Math.max(s, b), e]);
      if (!parts.length) { kept.push({ drop: clip.id }); continue; }
      parts.forEach(([start, stopAt], i) => kept.push(piece(start, stopAt, i ? nextId(d, 'main') : clip.id)));
    }
    const gone = closeTime(d, a, b);
    const ids = [];
    for (const item of kept) {
      if (item.drop) { drop(d, item.drop); gone.push(item.drop); continue; }
      put(d, { ...item, at: place });
      place += item.len;
      if (item.by === by) ids.push(item.id);
    }
    return { ids, gone };
  },

  /** 줄에 놓는다. 화면 줄에는 main.insert를 쓴다 */
  add: (d, { items = [], by }) => ({
    ids: items.map((raw) => {
      if (raw.lane === 'main') stop('화면 줄에는 main.insert로 넣습니다.');
      const item = put(d, make(d, raw.lane, raw, by));
      if (item.lane === 'title') for (const other of onLane(d, 'title')) if (other.id !== item.id && other.full && item.full) drop(d, other.id); // 처음부터 끝까지 떠 있는 제목은 하나다
      return item.id;
    }),
  }),

  set: (d, { id, patch = {}, by }) => {
    const item = get(d, id);
    const next = clean(item.lane, patch);
    if (next.media && !d.media[next.media]) stop(`재료 ${next.media}가 없습니다.`);
    let made = { ...item, ...next, by: by ?? item.by };
    if ('speed' in next && next.speed !== item.speed && (isSound(item.lane) || isVideo(item.lane)) && !item.full) {
      const ratio = item.speed / next.speed;
      const len = isSound(item.lane) ? round(item.len * ratio, 100) : Math.max(1, Math.round(item.len * ratio));
      const diff = len - item.len;
      if (item.lane === 'main') {
        if (d.link) for (const other of loose(d)) if (other.at >= item.at && other.at < end(item)) put(d, { ...other, at: round(item.at + (other.at - item.at) * ratio, 100), ...(isSound(other.lane) ? {} : { len: Math.max(1, Math.round(other.len * ratio)) }) });
        if (d.link) for (const other of loose(d)) if (other.at >= end(item)) put(d, { ...other, at: round(other.at + diff, 100) });
        for (const other of mainOf(d)) if (other.at > item.at) put(d, { ...other, at: other.at + diff });
      }
      made = { ...made, len };
    }
    put(d, fitSource(d, made));
    return { ids: [id] };
  },

  /** 화면 줄이 아닌 것을 옮기거나 길이를 바꾼다 */
  place: (d, { id, at: spot, len, lane, by }) => {
    const item = get(d, id);
    if (item.lane === 'main') stop('화면 줄의 조각은 main.move와 main.trim으로 옮깁니다.');
    const sound = isSound(item.lane);
    const next = { ...item, by: by ?? item.by };
    if (spot !== undefined) next.at = Math.max(0, sound ? round(num(spot, item.at), 100) : Math.round(num(spot, item.at)));
    if (len !== undefined) next.len = Math.max(1, sound ? round(num(len, item.len), 100) : Math.round(num(len, item.len)));
    if (lane && lane !== item.lane) {
      if (!sound || !isSound(lane)) stop('소리끼리만 줄을 옮길 수 있습니다.');
      next.lane = lane;
    }
    if (spot !== undefined || len !== undefined) if (item.full) next.full = false;
    put(d, fitSource(d, next));
    return { ids: [id] };
  },

  /** 화면 줄이 아닌 것의 앞이나 뒤를 자른다. 소리와 영상은 원본에서 쓰는 자리도 함께 바뀐다 */
  trim: (d, { id, head = 0, tail = 0, by }) => {
    const item = get(d, id);
    if (item.lane === 'main') return OPS['main.trim'](d, { id, head, tail, by });
    const sound = isSound(item.lane);
    const media = d.media[item.media];
    const moves = (sound || item.lane === 'over') && media && media.kind !== 'image';
    let h = sound ? round(num(head, 0), 100) : Math.round(num(head, 0));
    const t = sound ? round(num(tail, 0), 100) : Math.round(num(tail, 0));
    h = Math.max(h, -item.at);
    if (moves) h = Math.max(h, -((item.in / item.speed) * d.fps));
    if (item.len - h - t < 1) stop(`${id}의 길이보다 많이 자를 수 없습니다.`);
    put(d, fitSource(d, { ...item, at: round(item.at + h, 100), len: sound ? round(item.len - h - t, 100) : Math.round(item.len - h - t), full: item.full ? false : item.full, ...(moves ? { in: round(item.in + (h / d.fps) * item.speed) } : {}), by: by ?? item.by }));
    return { ids: [id] };
  },

  remove: (d, { ids = [] }) => {
    const gone = [];
    const clips = ids.map((id) => get(d, id)).filter((item) => item.lane === 'main').sort((a, b) => b.at - a.at);
    for (const id of ids) if (d.items[id] && d.items[id].lane !== 'main') { drop(d, id); gone.push(id); }
    for (const clip of clips) {
      const now = d.items[clip.id];
      gone.push(clip.id, ...closeTime(d, now.at, end(now)));
      drop(d, clip.id);
      for (const other of mainOf(d)) if (other.at > now.at) put(d, { ...other, at: other.at - now.len });
    }
    return { ids: [], gone };
  },

  /** 제목, 자막의 생김새. target: title | talk | tell */
  style: (d, { target, patch = {} }) => {
    const old = d.styles[target] ?? stop(`없는 스타일입니다: ${target}`);
    const next = { ...old };
    if ('font' in patch) next.font = text(patch.font, 40) || old.font;
    if ('weight' in patch) next.weight = num(patch.weight, old.weight, 100, 900);
    if ('size' in patch && old.size) next.size = Math.round(num(patch.size, old.size, 12, 400));
    if ('color' in patch) next.color = color(patch.color, old.color);
    if ('y' in patch && old.y !== undefined) next.y = Math.round(num(patch.y, old.y, 0, d.h));
    if ('maxWidth' in patch) next.maxWidth = Math.round(num(patch.maxWidth, old.maxWidth, 100, d.w));
    if ('anim' in patch) next.anim = LOOK.anim(patch.anim);
    if ('box' in patch) next.box = patch.box ? { color: color(patch.box.color, old.box?.color ?? '#000000'), alpha: num(patch.box.alpha, old.box?.alpha ?? 1, 0, 1), padX: num(patch.box.padX, old.box?.padX ?? 27, 0, 200), padY: num(patch.box.padY, old.box?.padY ?? 21, 0, 200), radius: num(patch.box.radius, old.box?.radius ?? 15, 0, 200) } : null;
    if ('stroke' in patch) next.stroke = patch.stroke ? { color: color(patch.stroke.color, old.stroke?.color ?? '#000000'), width: num(patch.stroke.width, old.stroke?.width ?? 7, 0, 60) } : null;
    if ('shadow' in patch) next.shadow = patch.shadow ? { color: text(patch.shadow.color, 40) || old.shadow?.color || 'rgba(0,0,0,.55)', blur: num(patch.shadow.blur, old.shadow?.blur ?? 16, 0, 200), y: num(patch.shadow.y, old.shadow?.y ?? 4, -100, 100) } : null;
    if (Array.isArray(patch.lines) && old.lines) next.lines = old.lines.map((line, i) => ({ size: Math.round(num(patch.lines[i]?.size, line.size, 12, 400)), y: Math.round(num(patch.lines[i]?.y, line.y, 0, d.h)), color: color(patch.lines[i]?.color, line.color) }));
    d.styles = { ...d.styles, [target]: next };
    return { styles: [target] };
  },

  /** 화면 틀을 바꾼다. 자막 스타일도 그 틀의 것으로 바뀐다 */
  frame: (d, { frame }) => {
    const made = structuredClone(FRAMES[frame] ?? stop(`없는 화면 틀입니다: ${frame}`));
    Object.assign(d, { frame, w: made.w, h: made.h, bg: made.bg, win: made.win, styles: made.styles });
    return { frame };
  },

  /** 이름, 바탕색, 영상 자리, 사람마다의 자막 색, 함께 움직이기, 소리 크기 */
  project: (d, { patch = {} }) => {
    if ('name' in patch) d.name = text(patch.name, 80).trim() || d.name;
    if ('bg' in patch) d.bg = color(patch.bg, d.bg);
    if ('win' in patch) d.win = rect({ ...d.win, ...patch.win });
    if ('link' in patch) d.link = Boolean(patch.link);
    if ('duck' in patch) d.duck = num(patch.duck, d.duck, 0, 40);
    if ('loud' in patch) d.loud = num(patch.loud, d.loud, -30, -6);
    if (Array.isArray(patch.people)) d.people = patch.people.slice(0, 12).map((person) => ({ name: text(person?.name, 20).trim(), color: color(person?.color, '#FFE232') })).filter((person) => person.name);
    return {};
  },

  'media.add': (d, { media }) => {
    d.media = { ...d.media };
    d.seq.m = Math.max(d.seq.m ?? 0, Number(media.id.slice(1)) || 0);
    d.media[media.id] = media;
    return { media: media.id };
  },
  'media.set': (d, { id, patch }) => {
    if (!d.media[id]) stop(`재료 ${id}가 없습니다.`);
    d.media = { ...d.media, [id]: { ...d.media[id], ...patch } };
    return { media: id };
  },
  'media.remove': (d, { id }) => {
    const users = Object.values(d.items).filter((item) => item.media === id).map((item) => item.id);
    const { gone } = users.length ? OPS.remove(d, { ids: users }) : { gone: [] };
    d.media = { ...d.media };
    delete d.media[id];
    return { gone, media: id };
  },

  restore: (d, { project }) => {
    for (const key of Object.keys(d)) if (!(key in project)) delete d[key];
    Object.assign(d, project, { items: { ...project.items }, seq: { ...project.seq } });
    return { restored: true };
  },
};
export const OP_NAMES = Object.keys(OPS);

/**
 * @returns {{ project, ids?: string[], gone?: string[] }} ids는 새로 생기거나 바뀐 것, gone은 지워진 것
 */
export function apply(project, op) {
  const work = OPS[op?.type] ?? stop(`없는 연산입니다: ${op?.type}`);
  const draft = { ...project, items: { ...project.items }, seq: { ...project.seq } };
  const note = work(draft, op) ?? {};
  settle(draft);
  return { project: draft, ...note };
}

/** 두 프로젝트에서 달라진 조각들. 화면이 무엇을 움직여 보여 줄지 정할 때 쓴다 */
export function changes(before, after) {
  const added = [];
  const changed = [];
  const removed = [];
  for (const id of Object.keys(after.items)) {
    if (!before.items[id]) added.push(id);
    else if (before.items[id] !== after.items[id]) changed.push(id);
  }
  for (const id of Object.keys(before.items)) if (!after.items[id]) removed.push(id);
  return { added, changed, removed };
}

// 살피기 ----------------------------------------------------------------------

/**
 * 셀 수 있는 문제를 찾는다. AI의 눈대중 대신 계산으로 잡을 수 있는 것만 본다
 * @param speech project.js의 spoken()이 돌려준 낱말들
 * @returns [{ level: 'bad' | 'warn', at, ids, text }]
 */
export function inspect(p, speech = []) {
  const out = [];
  const say = (level, place, ids, words) => out.push({ level, at: place, ids, text: words });
  const s = (f) => (f / p.fps).toFixed(2);
  const main = mainOf(p);
  const whole = total(p);
  if (!main.length) { say('bad', 0, [], '화면 줄이 비어 있습니다.'); return out; }

  for (const clip of main) if (clip.len < Math.round(p.fps * 0.3)) say('warn', clip.at, [clip.id], `${clip.id}가 ${s(clip.len)}초라서 번쩍이는 것처럼 보일 수 있습니다.`);
  for (let i = 1; i < main.length; i += 1) {
    const [a, b] = [main[i - 1], main[i]];
    if (a.media && a.media === b.media && p.media[a.media]?.kind === 'video') {
      const gap = b.in - sourceEnd(p, a);
      const same = a.cam.zoom === b.cam.zoom && a.cam.x === b.cam.x && a.cam.y === b.cam.y && !a.camTo;
      if (Math.abs(gap) > 0.04 && Math.abs(gap) < 1.5 && same && !b.enter) say('warn', b.at, [a.id, b.id], `${a.id}와 ${b.id}는 같은 장면에서 ${Math.abs(gap).toFixed(2)}초만 건너뛰어 몸이 툭 튀어 보일 수 있습니다. 화면을 당기거나 다른 장면을 끼우세요.`);
    }
  }

  const caps = onLane(p, 'caption');
  for (const cap of caps) {
    if (cap.len < Math.round(p.fps * 0.42)) say('warn', cap.at, [cap.id], `${cap.id} 자막이 ${s(cap.len)}초만 떠 있어 읽기 어렵습니다.`);
    const longest = Math.max(...cap.text.split('\n').map((line) => [...line.replace(/[\s.,!?…"'“”‘’()~]/g, '')].length));
    if (longest > 18) say('warn', cap.at, [cap.id], `${cap.id} 자막 한 줄이 ${longest}자입니다. 두 장으로 나누는 것이 읽기 쉽습니다.`);
    const perSecond = [...cap.text.replace(/\s/g, '')].length / Math.max(0.1, cap.len / p.fps);
    if (perSecond > 16) say('warn', cap.at, [cap.id], `${cap.id} 자막은 1초에 ${perSecond.toFixed(0)}자를 읽어야 합니다.`);
  }
  for (let i = 1; i < caps.length; i += 1) if (caps[i].at < end(caps[i - 1]) - 0.5 && JSON.stringify(caps[i].pos) === JSON.stringify(caps[i - 1].pos)) say('bad', caps[i].at, [caps[i - 1].id, caps[i].id], `${caps[i - 1].id}와 ${caps[i].id} 자막이 같은 자리에서 겹칩니다.`);
  for (const item of Object.values(p.items)) if (!item.full && item.lane !== 'main' && item.at >= whole - 0.5) say('bad', item.at, [item.id], `${item.id}가 영상이 끝난 뒤(${s(whole)}초)에 있어 보이거나 들리지 않습니다.`);

  for (const word of speech) if (word.cut) say('bad', word.cut === 'head' ? word.at : word.to, [word.item], `${word.item}의 ${word.cut === 'head' ? '앞' : '뒤'}에서 "${word.text}"의 말이 잘립니다.`);
  if (speech.length) {
    let last = null;
    for (const word of speech) {
      if (last && word.at - last.to > p.fps * 1.2 && !caps.some((cap) => cap.at < word.at && end(cap) > last.to)) say('warn', last.to, [], `${s(last.to)}~${s(word.at)}초에 말도 자막도 없습니다.`);
      if (!last || word.to > last.to) last = word;
    }
  }
  const quiet = main.filter((clip) => !audible(p, clip));
  for (const clip of quiet) {
    const covered = Object.values(p.items).some((item) => isSound(item.lane) && item.at <= clip.at + 1 && end(item) >= end(clip) - 1);
    if (!covered && clip.len > p.fps * 0.7) say('warn', clip.at, [clip.id], `${clip.id}(${s(clip.at)}~${s(end(clip))}초)에 아무 소리도 없는 자리가 있을 수 있습니다.`);
  }
  return out.sort((a, b) => a.at - b.at);
}
