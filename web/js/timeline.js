// 작업대. 종이 테이프처럼 놓인 조각들을 보여 주고, 사람이 끌어서 옮기고 자를 수 있게 한다.
import { LANES, clock, end, isSound, mainOf, onLane, sourceEnd, total } from '/shared/project.js';
import { html, useEffect, useLayoutEffect, useRef, useState } from './h.js';
import { icon } from './icons.js';
import { go, player, toggle } from './player.js';
import { S, colorOf, edit, onEdit, oops, post, redo, set, undo, use, watch } from './store.js';

const HIGH = { title: 24, caption: 28, graphic: 24, over: 38, main: 62, voice: 38, sfx: 24, music: 30 };
const ALWAYS = ['title', 'caption', 'main', 'sfx'];
const RULER = 22;
const LEAST = 0.005; // 두 시간짜리도 한눈에 들어오는 크기
const WIDEST = 4000; // 이보다 넓은 조각은 보이는 데만 그린다
const PAD = 12; // 0초 앞에 조금 남기는 자리
const X = (f) => PAD + f * S.zoom;

/** 겹치는 것들을 아래 칸으로 내린다 */
function pack(items) {
  const rows = [];
  const place = new Map();
  for (const item of items) {
    let row = rows.findIndex((stop) => stop <= item.at + 0.5);
    if (row < 0) { row = rows.length; rows.push(0); }
    rows[row] = end(item);
    place.set(item.id, row);
  }
  return { place, count: Math.max(1, rows.length) };
}

// 자리 계산. 색연필이 어디로 날아갈지 정할 때도 쓴다 ------------------------------------------

export const geo = {
  scroll: null,
  x: (f) => { const box = geo.scroll?.getBoundingClientRect(); return box ? box.left + X(f) - geo.scroll.scrollLeft : 0; },
  lane: (lane) => geo.scroll?.querySelector(`[data-lane="${lane}"]`)?.getBoundingClientRect() ?? null,
  block: (id) => geo.scroll?.querySelector(`[data-id="${id}"]`)?.getBoundingClientRect() ?? null,
  box: () => geo.scroll?.getBoundingClientRect() ?? null,
  /** 그 순간이 보이게 옆으로 민다 */
  show(f, to = f) {
    const el = geo.scroll;
    if (!el || auto) return;
    const [a, b] = [X(f), X(to)];
    if (a < el.scrollLeft + 8 || b > el.scrollLeft + el.clientWidth - 40) el.scrollTo({ left: Math.max(0, Math.min(a - 60, b - el.clientWidth + 90 > a - 60 ? a - 60 : b - el.clientWidth + 90)), behavior: 'auto' });
  },
};
let auto = true; // 사람이 크기를 바꾸기 전까지는 전체가 보이게 맞춘다
/** @param loose 조각이 늘 때마다 크기가 바뀌면 어지럽다. 넘치거나 너무 헐렁해질 때만 넉넉하게 다시 맞춘다 */
export function fitAll(loose = false) {
  auto = true;
  const el = geo.scroll;
  if (!el?.clientWidth || !S.project) return;
  const whole = total(S.project);
  const least = S.project.fps * 14;
  const room = el.clientWidth - 46 - PAD;
  if (loose === true) {
    const shown = room / S.zoom;
    if (whole <= shown + 1 && (whole > shown * 0.45 || shown <= least + 1)) return;
  }
  const zoom = Math.max(LEAST, Math.min(9, room / Math.max(least, whole * (loose === true ? 1.3 : 1))));
  if (Math.abs(zoom / S.zoom - 1) < 0.002) return;
  el.classList.remove('live');
  set({ zoom });
  el.scrollLeft = 0;
}
export function zoomTo(zoom, pivot = null) {
  auto = false;
  const el = geo.scroll;
  const next = Math.max(LEAST, Math.min(24, zoom));
  const x = pivot ?? el.clientWidth / 2;
  const f = (el.scrollLeft + x - PAD) / S.zoom;
  set({ zoom: next });
  requestAnimationFrame(() => { el.scrollLeft = PAD + f * next - x; });
}
let moving;
onEdit(({ by }) => { // 에이전트가 고칠 때는 조각들이 미끄러지듯 움직인다
  if (by !== 'me') { geo.scroll?.classList.add('live'); clearTimeout(moving); moving = setTimeout(() => geo.scroll?.classList.remove('live'), 420); }
  if (auto) requestAnimationFrame(() => fitAll(true));
});

watch(['crew'], () => { if (auto && !S.crew.some((worker) => ['starting', 'thinking', 'working', 'waiting'].includes(worker.state))) fitAll(); }); // 일이 다 끝나면 딱 맞춘다

// 그림 ------------------------------------------------------------------------

const strips = new Map();
const graphs = new Map();
function stripOf(media, done) {
  if (!strips.has(media.key)) { const image = new Image(); image.src = `/strip/${media.key}.jpg`; strips.set(media.key, image); }
  const image = strips.get(media.key);
  if (!image.complete) image.addEventListener('load', done, { once: true });
  return image.complete && image.naturalWidth ? image : null;
}
function peaksOf(media, done) {
  if (!media.lib && !S.gear[media.id]?.peaks) return null; // 아직 재는 중이다. 다 되면 다시 그린다
  if (!graphs.has(media.key)) graphs.set(media.key, fetch(`/peaks/${media.id}`).then((answer) => (answer.ok ? answer.arrayBuffer() : null)).then((data) => { if (data) graphs.set(media.key, new Uint8Array(data)); else graphs.delete(media.key); }).catch(() => graphs.delete(media.key)));
  const got = graphs.get(media.key);
  if (got instanceof Promise) { got.then(done); return null; }
  return got;
}
function wave(ctx, peaks, from, to, x, y, w, h, color, [left, right] = [0, w]) {
  ctx.fillStyle = color;
  const step = 2;
  for (let i = Math.max(0, Math.floor(left / step) * step); i < Math.min(w, right); i += step) {
    const a = Math.floor((from + ((to - from) * i) / w) * 50);
    const b = Math.max(a + 1, Math.floor((from + ((to - from) * (i + step)) / w) * 50));
    let top = 0;
    for (let k = a; k < b && k < peaks.length; k += 1) if (peaks[k] > top) top = peaks[k];
    const tall = Math.max(1, (top / 255) ** 1.5 * h);
    ctx.fillRect(x + i, y + (h - tall) / 2, step - 0.6, tall);
  }
}
/** @param view 조각에서 보이는 데 [왼쪽, 오른쪽] px. 아주 긴 조각은 여기만 그린다 */
function paintBlock(canvas, item, wide, high, again, view) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.ceil(wide));
  const [left, right] = [view[0], Math.min(w, view[1])];
  canvas.width = Math.max(1, right - left) * ratio;
  canvas.height = high * ratio;
  canvas.style.left = `${left}px`;
  canvas.style.width = `${Math.max(1, right - left)}px`;
  canvas.style.height = `${high}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.translate(-left, 0);
  const p = S.project;
  const media = p.media[item.media];
  if (!media) return;
  const stop = sourceEnd(p, item);
  if (isSound(item.lane)) {
    const peaks = peaksOf(media, again);
    if (peaks) wave(ctx, peaks, item.in, stop, 0, 2, w, high - 4, item.lane === 'music' ? '#AEB6B1' : item.lane === 'sfx' ? '#6F7874' : '#2B302E', [left, right]);
    return;
  }
  const tall = item.lane === 'main' && media.hasAudio ? high - 16 : high;
  if (media.kind === 'image') { const image = stripsImage(media, again); if (image) { const iw = (image.naturalWidth / image.naturalHeight) * tall; for (let x = Math.floor(left / iw) * iw; x < right; x += iw) ctx.drawImage(image, x, 0, iw, tall); } return; }
  const strip = S.gear[media.id]?.strip;
  const image = strip && stripOf(media, again);
  if (image) {
    const cell = Math.max(26, Math.min((strip.w / strip.h) * tall, 84)); // 옆을 조금 잘라서 더 자주 보여 준다
    const cut = (cell / tall) * strip.h;
    const focus = item.cam?.x ?? 0.5;
    for (let x = Math.floor(left / cell) * cell; x < right; x += cell) {
      const s = item.in + ((stop - item.in) * Math.min(w, x + cell / 2)) / w;
      const k = Math.min(strip.count - 1, Math.max(0, Math.round(s / strip.step)));
      const side = Math.max(0, Math.min(strip.w - cut, focus * strip.w - cut / 2));
      ctx.drawImage(image, (k % strip.cols) * strip.w + side, Math.floor(k / strip.cols) * strip.h, cut, strip.h, x, 0, cell - 1, tall);
    }
  }
  if (tall < high) {
    const peaks = peaksOf(media, again);
    ctx.fillStyle = '#1F2322';
    ctx.fillRect(left, tall, right - left, high - tall);
    if (peaks) wave(ctx, peaks, item.in, stop, 0, tall + 1, w, high - tall - 2, item.mute ? '#4D5451' : '#AEB6B1', [left, right]);
  }
}
function stripsImage(media, done) {
  if (!strips.has(media.key)) { const image = new Image(); image.src = `/media/${media.id}`; strips.set(media.key, image); }
  const image = strips.get(media.key);
  if (!image.complete) image.addEventListener('load', done, { once: true });
  return image.complete && image.naturalWidth ? image : null;
}

function Art({ item, wide, high }) {
  const ref = useRef(null);
  const [turn, again] = useState(0);
  const gear = S.gear[item.media];
  const long = wide > WIDEST;
  const look = () => { // 아주 긴 조각에서 지금 보이는 데. 조금씩 굴릴 때마다 다시 그리지 않게 넉넉히 잡는다
    if (!long || !geo.scroll) return [0, Math.ceil(wide)];
    const from = geo.scroll.scrollLeft - X(item.at);
    const a = Math.max(0, Math.floor((from - 900) / 600) * 600);
    return [Math.min(a, Math.max(0, Math.ceil(wide) - 1)), a + geo.scroll.clientWidth + 2400];
  };
  const [view, slide] = useState(look);
  useEffect(() => {
    if (!long || !geo.scroll) return undefined;
    const el = geo.scroll;
    const move = () => slide((old) => { const now = look(); return now[0] === old[0] && now[1] === old[1] ? old : now; });
    move();
    el.addEventListener('scroll', move, { passive: true });
    return () => el.removeEventListener('scroll', move);
  }, [long, item.at, Math.round(wide)]);
  const [from, to] = long ? view : [0, Math.ceil(wide)];
  useLayoutEffect(() => { if (ref.current) paintBlock(ref.current, item, wide, high, () => again((n) => n + 1), [from, to]); }, [from, to, Math.round(wide), high, item.in, item.len, item.media, item.speed, item.mute, item.cam?.x, gear?.strip, gear?.peaks, turn]);
  return html`<canvas ref=${ref}></canvas>`;
}

// 끌기 ------------------------------------------------------------------------

const drag = { now: null };
function magnets(skip) {
  const p = S.project;
  const out = [0, total(p), Math.round(player.f)];
  for (const item of Object.values(p.items)) if (!skip.has(item.id) && !item.full) out.push(item.at, end(item));
  return out;
}
function pull(f, points) {
  const reach = 7 / S.zoom;
  let best = f;
  let near = reach;
  for (const point of points) { const gap = Math.abs(point - f); if (gap < near) { near = gap; best = point; } }
  return best;
}
const frameAt = (clientX) => (clientX - geo.scroll.getBoundingClientRect().left + geo.scroll.scrollLeft - PAD) / S.zoom;

function grab(event, item, edge) {
  if (event.button !== 0) return;
  event.stopPropagation();
  event.preventDefault();
  if (S.tool === 'knife') { edit({ type: 'split', id: item.id, at: Math.round(frameAt(event.clientX)) }); return; }
  const picked = event.shiftKey || event.ctrlKey || event.metaKey ? (S.select.includes(item.id) ? S.select.filter((id) => id !== item.id) : [...S.select, item.id]) : S.select.includes(item.id) ? S.select : [item.id];
  set({ select: picked, media: '', tab: S.tab === 'props' || picked.length ? 'props' : S.tab });
  const p = S.project;
  const startX = event.clientX;
  const skip = new Set([item.id]);
  const points = magnets(skip);
  const main = item.lane === 'main';
  let moved = false;
  const move = (e) => {
    const d = (e.clientX - startX) / S.zoom;
    if (!moved && Math.abs(e.clientX - startX) < 4) return;
    moved = true;
    if (edge === 'l') { const to = pull(item.at + d, points); let head = Math.max(-item.at, Math.min(item.len - 2, to - item.at)); if (main) head = Math.min(item.len - 2, d); drag.now = { id: item.id, head: Math.round(head) }; if (!player.playing && head >= 0) go(item.at + Math.round(head)); } else if (edge === 'r') { const to = pull(end(item) + d, points); drag.now = { id: item.id, tail: Math.round(Math.min(item.len - 2, end(item) - to)) }; if (!player.playing && drag.now.tail >= 0) go(end(item) - drag.now.tail - 1); } else if (main) {
      const f = frameAt(e.clientX);
      const rest = mainOf(p).filter((other) => other.id !== item.id);
      let to = rest.findIndex((other) => f < other.at + other.len / 2);
      if (to < 0) to = rest.length;
      const caret = to < rest.length ? (rest[to].at > item.at ? rest[to].at - 0 : rest[to].at) : total(p);
      drag.now = { id: item.id, by: d, to, caret };
    } else {
      const at = item.at + d;
      const byHead = pull(at, points);
      const byTail = pull(at + item.len, points) - item.len;
      const best = Math.abs(byHead - at) <= Math.abs(byTail - at) && byHead !== at ? byHead : byTail !== at ? byTail : at;
      const over = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.dataset?.lane)?.dataset.lane;
      drag.now = { id: item.id, by: Math.max(0, best) - item.at, lane: isSound(item.lane) && isSound(over) ? over : item.lane };
    }
    set({ dragging: { ...drag.now } });
  };
  const drop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', drop);
    const now = drag.now;
    drag.now = null;
    set({ dragging: null });
    if (!moved) { if (!edge && !player.playing && (player.f < item.at || player.f >= end(item))) go(item.at); if (picked.length === 1 && !event.shiftKey) set({ select: [item.id] }); return; }
    if (!now) return;
    if (now.head) edit({ type: 'trim', id: item.id, head: now.head });
    else if (now.tail) edit({ type: 'trim', id: item.id, tail: now.tail });
    else if (main && now.to !== undefined) { const list = mainOf(p); if (list.findIndex((other) => other.id === item.id) !== now.to) edit({ type: 'main.move', id: item.id, to: now.to }); } else if (now.by) {
      const group = `drag${Date.now()}`;
      const others = S.select.filter((id) => id !== item.id && p.items[id] && p.items[id].lane !== 'main');
      edit({ type: 'place', id: item.id, at: item.at + now.by, lane: now.lane }, { group });
      for (const id of others) edit({ type: 'place', id, at: p.items[id].at + now.by }, { group });
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', drop);
}

// 재료를 끌어다 놓기 -----------------------------------------------------------------

export const cargo = { now: null }; // 끌고 있는 재료 { media, from, to } 또는 { sound }
export async function place(load, lane, f) {
  const p = S.project;
  if (load.sound) {
    try {
      const { media, volume } = await post('/api/sound', { name: load.sound });
      await edit({ type: 'add', items: [{ lane: 'sfx', media: media.id, at: f, len: media.dur * p.fps, volume }] });
    } catch (error) { oops(error); }
    return;
  }
  const media = p.media[load.media];
  if (!media) return;
  const from = load.from ?? 0;
  const to = load.to ?? (media.kind === 'image' ? 3 : media.dur);
  if (media.kind === 'audio') { await edit({ type: 'add', items: [{ lane: isSound(lane) ? lane : media.dur > 20 ? 'music' : 'voice', media: media.id, at: f, in: from, len: (to - from) * p.fps }] }); return; }
  if (lane === 'over') { await edit({ type: 'add', items: [{ lane: 'over', media: media.id, at: f, in: from, len: Math.round((to - from) * p.fps) }] }); return; }
  const list = mainOf(p);
  const index = f === null ? list.length : list.findIndex((clip) => f < clip.at + clip.len / 2);
  await edit({ type: 'main.insert', index: index < 0 ? list.length : index, clips: [{ media: media.id, in: from, len: Math.max(1, Math.round((to - from) * p.fps)) }] });
}

// 부품 ------------------------------------------------------------------------

function Block({ item, high, row = 0, state = '' }) {
  const p = S.project;
  const now = S.dragging?.id === item.id ? S.dragging : null;
  let { at: left, len } = item;
  if (now) { if (now.head !== undefined) { if (item.lane !== 'main') left += now.head; len -= now.head; } if (now.tail !== undefined) len -= now.tail; if (now.by !== undefined) left += now.by; }
  const wide = Math.max(2, len * S.zoom - 1);
  const flash = S.flash[item.id];
  const by = flash?.by && flash.by !== 'me' ? flash.by : item.by;
  const media = p.media[item.media];
  const text = item.lane === 'title' ? item.lines.map((line) => line.text).join(' / ') : item.lane === 'caption' ? item.text.replaceAll('\n', ' ') : item.lane === 'graphic' ? item.text || { box: '네모', circle: '동그라미', arrow: '화살표', line: '선', image: '사진', dim: '어둡게', screen: '글씨 화면', mosaic: '가리기' }[item.kind] : item.lane === 'main' || item.lane === 'over' ? item.note || (item.media ? '' : '검은 화면') : media?.lib ?? media?.name ?? '';
  const klass = `block ${item.lane} ${S.select.includes(item.id) ? 'sel' : ''} ${flash ? flash.kind : ''} ${now?.by !== undefined ? 'drag' : ''} ${state} ${item.lane === 'main' && !item.media ? 'blackout' : ''}`;
  return html`<div class=${klass} data-id=${item.id} style=${{ left: `${X(left)}px`, width: `${wide}px`, top: `${row * high}px`, height: `${high - (row ? 1 : 0)}px`, '--by': colorOf(flash ? flash.by : by) ?? 'transparent' }}
    onPointerDown=${(e) => grab(e, item, null)} title=${`${LANES[item.lane].name} ${item.id}, ${(item.at / p.fps).toFixed(2)}~${(end(item) / p.fps).toFixed(2)}초${text ? `\n${text}` : ''}`}>
    ${(media && item.lane !== 'graphic') && html`<${Art} item=${now ? { ...item, len, in: item.in + ((now.head ?? 0) / p.fps) * (item.speed ?? 1) } : item} wide=${wide} high=${high - (row ? 1 : 0)} />`}
    ${wide > 16 && !isSound(item.lane) && html`<span class="txt" style=${{ lineHeight: item.lane === 'main' || item.lane === 'over' ? undefined : `${high}px` }}>${text}</span>`}
    ${wide > 30 && isSound(item.lane) && item.lane !== 'voice' && html`<span class="txt" style=${{ lineHeight: `${high}px`, position: 'relative' }}>${text}</span>`}
    ${wide > 14 && !item.full && html`<div class="edge l" onPointerDown=${(e) => grab(e, item, 'l')}></div><div class="edge r" onPointerDown=${(e) => grab(e, item, 'r')}></div>`}
  </div>`;
}

function Ruler() {
  use('zoom', 'project');
  const ref = useRef(null);
  useEffect(() => {
    const el = geo.scroll;
    const paint = () => {
      const canvas = ref.current;
      if (!canvas || !el) return;
      const ratio = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      canvas.width = w * ratio; canvas.height = RULER * ratio; canvas.style.width = `${w}px`;
      const ctx = canvas.getContext('2d');
      ctx.scale(ratio, ratio);
      const perSecond = S.zoom * S.project.fps;
      const step = [0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * perSecond > 58) ?? 600; // 자의 큰 눈금(초)
      const fine = step / 5;
      ctx.font = '500 11.5px "Plex KR"';
      ctx.textBaseline = 'middle';
      const from = Math.max(0, Math.floor((el.scrollLeft - PAD) / perSecond / fine) * fine);
      for (let i = Math.round(from / fine); i * fine * perSecond + PAD < el.scrollLeft + w; i += 1) {
        const s = i * fine;
        const x = Math.round(PAD + s * perSecond - el.scrollLeft) + 0.5;
        const big = Math.abs(s / step - Math.round(s / step)) < 1e-6;
        ctx.fillStyle = big ? '#7C8581' : '#4A514E';
        ctx.fillRect(x, big ? 13 : 17, 1, RULER);
        if (big) { ctx.fillStyle = '#A3ABA6'; const m = Math.floor(s / 60 + 1e-6); const rest = step < 1 ? (s - m * 60).toFixed(1) : String(Math.round(s - m * 60)); ctx.fillText(m ? `${m}:${rest.padStart(step < 1 ? 4 : 2, '0')}` : rest, x + 4, 8); }
      }
    };
    paint();
    el.addEventListener('scroll', paint);
    const eye = new ResizeObserver(paint);
    eye.observe(el);
    document.fonts.ready.then(paint);
    return () => { el.removeEventListener('scroll', paint); eye.disconnect(); };
  });
  const scrub = (event) => {
    event.preventDefault();
    const to = (e) => go(frameAt(e.clientX));
    to(event);
    const stop = () => { window.removeEventListener('pointermove', to); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', to);
    window.addEventListener('pointerup', stop);
  };
  return html`<canvas class="ruler" ref=${ref} onPointerDown=${scrub}></canvas>`;
}

function Head() {
  const ref = useRef(null);
  use('zoom');
  useEffect(() => {
    const move = (f, playing) => { if (ref.current) ref.current.style.transform = `translateX(${X(f)}px)`; if (playing && S.follow !== false) { const el = geo.scroll; const x = X(f) - el.scrollLeft; if (x > el.clientWidth - 30 || x < 0) el.scrollLeft = X(f) - 40; } };
    move(player.f, false);
    return player.onTick(move);
  });
  return html`<div class="head" ref=${ref}></div>`;
}

function Clock() {
  const ref = useRef(null);
  use('project');
  useEffect(() => { const show = (f) => { if (ref.current) ref.current.firstChild.textContent = clock(S.project, f); }; show(player.f); return player.onTick(show); });
  return html`<div class="clock" ref=${ref}><span></span><small>${` / ${clock(S.project, total(S.project))}`}</small></div>`;
}

function PlayButton() {
  const [on, turn] = useState(false);
  useEffect(() => { turn(player.playing); return player.onTick((f, playing) => turn(playing)); }, []);
  return html`<button class="btn icon" onClick=${toggle} aria-label=${on ? '멈추기' : '재생'} title="스페이스">${icon(on ? 'pause' : 'play')}</button>`;
}

export function Bench({ high }) {
  use('project', 'zoom', 'select', 'flash', 'leaving', 'ghosts', 'dragging', 'gear', 'tool', 'issues', 'follow', 'undo', 'redo', 'caret', 'hot');
  const ref = useRef(null);
  useLayoutEffect(() => { geo.scroll = ref.current; const eye = new ResizeObserver(() => { if (auto) fitAll(); }); eye.observe(ref.current); fitAll(); return () => eye.disconnect(); }, []);
  const p = S.project;
  const ghosts = Object.entries(S.ghosts).filter(([, one]) => one?.list?.length);
  const lanes = Object.keys(LANES).filter((lane) => ALWAYS.includes(lane) || onLane(p, lane).length || S.hot === lane || S.caret?.lane === lane || ghosts.some(([, one]) => one.lane === lane));
  const packed = Object.fromEntries(lanes.map((lane) => [lane, lane === 'main' ? { place: new Map(), count: 1 } : pack(onLane(p, lane))]));
  const wide = Math.max(ref.current?.clientWidth ?? 0, PAD + (total(p) + p.fps * 6) * S.zoom);

  const wheel = (event) => {
    if (event.ctrlKey || event.metaKey) { event.preventDefault(); zoomTo(S.zoom * Math.exp(-event.deltaY * 0.0016), event.clientX - ref.current.getBoundingClientRect().left); } else if (!event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX) && ref.current.scrollHeight <= ref.current.clientHeight + 2) { event.preventDefault(); ref.current.scrollLeft += event.deltaY; }
  };
  useEffect(() => { const el = ref.current; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); }, []);

  const over = (event) => {
    if (!cargo.now) return;
    event.preventDefault();
    const lane = event.target.closest?.('[data-lane]')?.dataset.lane ?? 'main';
    const f = Math.max(0, pull(frameAt(event.clientX), magnets(new Set())));
    const media = p.media[cargo.now.media];
    const sound = cargo.now.sound || media?.kind === 'audio';
    let to = sound ? (isSound(lane) ? lane : cargo.now.sound ? 'sfx' : 'voice') : lane === 'over' ? 'over' : 'main';
    if (cargo.now.sound) to = 'sfx';
    let at = f;
    if (to === 'main') { const list = mainOf(p); const next = list.find((clip) => f < clip.at + clip.len / 2); at = next ? next.at : total(p); }
    if (S.caret?.at !== at || S.caret?.lane !== to) set({ caret: { at, lane: to, f } });
  };
  const land = (event) => { event.preventDefault(); const spot = S.caret; const load = cargo.now; cargo.now = null; set({ caret: null }); if (spot && load) place(load, spot.lane, spot.lane === 'main' ? spot.f : spot.at); };
  const empty = !Object.keys(p.items).length;

  return html`<section class="bench" style=${{ height: `${high}px` }} aria-label="타임라인">
    <div class="bar">
      <div>
        <button class="btn bare small icon" disabled=${!S.undo} onClick=${undo} title="되돌리기 (Ctrl+Z)" aria-label="되돌리기">${icon('undo')}</button>
        <button class="btn bare small icon" disabled=${!S.redo} onClick=${redo} title="다시 하기 (Ctrl+Shift+Z)" aria-label="다시 하기">${icon('redo')}</button>
        <button class="btn bare small" onClick=${() => splitHere()} title="재생 위치에서 나누기 (S)">나누기</button>
        <button class="btn bare small" aria-pressed=${S.tool === 'knife'} onClick=${() => set({ tool: S.tool === 'knife' ? 'pick' : 'knife' })} title="누르는 곳마다 자르기 (B)">칼</button>
        <button class="btn bare small" disabled=${!S.select.length} onClick=${() => removePicked()} title="지우기 (Delete)">지우기</button>
      </div>
      <div>
        <button class="btn bare icon" onClick=${() => go(0)} aria-label="처음으로" title="Home">${icon('first')}</button>
        <${PlayButton} />
        <button class="btn bare icon" onClick=${() => go(total(p) - 1)} aria-label="끝으로" title="End">${icon('last')}</button>
        <${Clock} />
      </div>
      <div>
        <button class="btn bare small" aria-pressed=${p.link} onClick=${() => edit({ type: 'project', patch: { link: !p.link } })} title="화면을 자르거나 옮길 때 자막과 소리도 따라 움직입니다">함께 움직이기</button>
        <input type="range" min=${Math.log(LEAST)} max="3.1" step="0.05" value=${Math.log(S.zoom)} onInput=${(e) => zoomTo(Math.exp(Number(e.target.value)))} aria-label="타임라인 크기" />
        <button class="btn bare small" onClick=${() => fitAll()} title="전체 보기 (Shift+Z)">전체</button>
      </div>
    </div>
    <div class="table">
      <div class="names">${lanes.map((lane) => html`<div key=${lane} style=${{ height: `${HIGH[lane] * packed[lane].count}px` }}>${LANES[lane].name}</div>`)}</div>
      <div class=${`scroll ${S.tool === 'knife' ? 'knife' : ''}`} ref=${ref} onDragOver=${over} onDragLeave=${(e) => { if (e.target === ref.current) set({ caret: null }); }} onDrop=${land}
        onPointerDown=${(e) => { if (e.target.closest('.block, .ruler')) return; set({ select: [] }); go(frameAt(e.clientX)); }}>
        <div class="inner" style=${{ width: `${wide}px` }}>
          <${Ruler} />
          ${lanes.map((lane) => html`<div key=${lane} class=${`lane ${S.hot === lane ? 'hot' : ''}`} data-lane=${lane} style=${{ height: `${HIGH[lane] * packed[lane].count}px` }}>
            ${onLane(p, lane).map((item) => html`<${Block} key=${item.id} item=${item} high=${HIGH[lane]} row=${packed[lane].place.get(item.id) ?? 0} />`)}
            ${S.leaving.filter((item) => item.lane === lane).map((item) => html`<div key=${item.gone} class=${`block ${lane} leaving`} style=${{ left: `${X(item.at)}px`, width: `${Math.max(2, item.len * S.zoom - 1)}px`, height: `${HIGH[lane]}px`, '--by': colorOf(item.who) ?? 'transparent' }}><span class="txt" style=${{ lineHeight: `${HIGH[lane]}px` }}>${item.text ?? ''}</span></div>`)}
            ${ghosts.filter(([, one]) => one.lane === lane).map(([by, one]) => html`<${Ghost} key=${by} by=${by} one=${one} high=${HIGH[lane]} />`)}
            ${lane === 'main' && empty && !ghosts.length && html`<span class="hint">재료를 여기로 끌어다 놓거나, 오른쪽에서 시키세요</span>`}
          </div>`)}
          ${S.issues.map((one, i) => html`<div key=${i} class="spot" style=${{ left: `${X(one.at)}px`, top: '26px', bottom: 'auto', '--by': one.level === 'bad' ? '#FF6B5A' : colorOf(one.by) }} title=${one.text}></div>`)}
          ${S.caret && html`<div class="caret" style=${{ left: `${X(S.caret.at)}px` }}></div>`}
          ${S.dragging?.caret !== undefined && html`<div class="caret" style=${{ left: `${X(S.dragging.caret)}px` }}></div>`}
          <${Head} />
        </div>
      </div>
    </div>
  </section>`;
}

/** 에이전트가 적고 있는 것. 아직 놓이지 않아서 점선으로 보인다 */
function Ghost({ by, one, high }) {
  const p = S.project;
  let list = one.list;
  if (one.lane === 'main') { const clips = mainOf(p); const at = one.before ? clips.find((clip) => clip.id === one.before)?.at : one.after ? end(clips.find((clip) => clip.id === one.after) ?? { at: 0, len: 0 }) : total(p); let spot = clips.length ? at ?? total(p) : 0; list = list.map((clip) => { const made = { ...clip, at: spot }; spot += clip.len; return made; }); }
  return list.map((item, i) => html`<div key=${`${by}${i}`} class="block ghost" style=${{ left: `${X(item.at)}px`, width: `${Math.max(10, item.len * S.zoom - 1)}px`, height: `${high}px`, '--by': colorOf(by) }}><span class="txt" style=${{ lineHeight: `${high - 3}px` }}>${item.text}</span></div>`);
}

export function splitHere() {
  const p = S.project;
  const f = Math.round(player.f);
  const inside = (item) => f > item.at && f < end(item);
  const picked = S.select.map((id) => p.items[id]).filter((item) => item && inside(item));
  const targets = picked.length ? picked : mainOf(p).filter(inside);
  const group = `split${Date.now()}`;
  for (const item of targets) edit({ type: 'split', id: item.id, at: f }, { group });
}
export function removePicked() {
  if (!S.select.length) return;
  const ids = S.select.filter((id) => S.project.items[id]);
  set({ select: [] });
  if (ids.length) edit({ type: 'remove', ids });
}
