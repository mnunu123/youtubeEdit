// 미리보기. 완성본과 같은 함수(shared/compose.js)로 그리고, 소리는 같은 계획(shared/sound.js)으로 낸다.
// 시계는 소리다. 그림이 조금 늦거나 빠르면 그림 쪽을 맞춘다.
import { draw } from '/shared/compose.js';
import { FONTS, end, isVideo, mainOf, onLane, sourceAt, total } from '/shared/project.js';
import { plan, talking } from '/shared/sound.js';
import { S, onEdit, speechNow, watch, wordList } from './store.js';

const POOL = 6;
const small = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export const player = {
  f: 0, playing: false, canvas: null, trial: null, ears: new Set(),
  onTick(fn) { this.ears.add(fn); return () => this.ears.delete(fn); },
};
const tick = () => { for (const fn of player.ears) fn(player.f, player.playing); };

// 그림 -----------------------------------------------------------------------

const reels = new Map(); // 조각 번호 → { video, media, used }
const strips = new Map();
const photos = new Map();
const last = new Map(); // 조각마다 마지막으로 보인 그림

const urlOf = (media) => `/media/${media.id}${S.gear[media.id]?.proxy ? '?small' : ''}`;
function reel(item) {
  const media = S.project.media[item.media];
  const url = urlOf(media);
  let one = reels.get(item.id);
  if (one && one.url !== url) { one.video.removeAttribute('src'); one.video.load(); reels.delete(item.id); one = null; }
  if (!one) {
    const old = reels.size >= POOL ? [...reels.entries()].sort((a, b) => a[1].used - b[1].used)[0] : null;
    let video;
    if (old) { reels.delete(old[0]); last.delete(old[0]); ({ video } = old[1]); video.pause(); if (old[1].url !== url) video.src = url; } else { video = document.createElement('video'); video.muted = true; video.playsInline = true; video.preload = 'auto'; video.src = url; }
    one = { video, url, want: null, used: 0 };
    video.onseeked = () => { one.busy = false; if (one.next !== null && one.next !== undefined) { const to = one.next; one.next = null; seek(one, to); } else paintSoon(); };
    video.onloadeddata = () => { if (one.next !== null && one.next !== undefined) { const to = one.next; one.next = null; one.busy = false; seek(one, to); } paintSoon(); };
    video.onerror = () => { one.broken = true; paintSoon(); };
    reels.set(item.id, one);
  }
  one.used = performance.now();
  return one;
}
function seek(one, to) {
  const { video } = one;
  if (video.readyState < 1) { one.next = to; one.busy = true; return; }
  if (Math.abs(video.currentTime - to) < 0.008 && !video.seeking) return;
  if (one.busy && video.seeking) { one.next = to; return; } // 끄는 동안에는 마지막 자리만 찾아간다
  one.busy = true;
  video.currentTime = to;
}

/** 영상이 아직 준비되지 않았을 때 대신 보여 줄 작은 그림 */
function stand(item, seconds) {
  const media = S.project.media[item.media];
  const strip = S.gear[media.id]?.strip;
  if (!strip) return null;
  if (!strips.has(media.key)) { const image = new Image(); image.src = `/strip/${media.key}.jpg`; image.onload = paintSoon; strips.set(media.key, image); }
  const image = strips.get(media.key);
  if (!image.complete || !image.naturalWidth) return null;
  const k = Math.min(strip.count - 1, Math.max(0, Math.round(seconds / strip.step)));
  const cell = small(strip.w, strip.h);
  cell.getContext('2d').drawImage(image, (k % strip.cols) * strip.w, Math.floor(k / strip.cols) * strip.h, strip.w, strip.h, 0, 0, strip.w, strip.h);
  return { image: cell, w: strip.w, h: strip.h };
}
function photo(id) {
  const media = S.project.media[id];
  if (!media) return null;
  if (!photos.has(media.key)) { const image = new Image(); image.src = `/media/${id}`; image.onload = paintSoon; photos.set(media.key, image); }
  const image = photos.get(media.key);
  return image.complete && image.naturalWidth ? { image, w: image.naturalWidth, h: image.naturalHeight } : null;
}

const env = {
  scale: 1, canvas: small, hide: null,
  still: photo,
  frame(item, seconds, f) {
    const media = S.project.media[item.media];
    if (!media) return null;
    if (media.kind === 'image') return photo(item.media);
    const one = reel(item);
    const { video } = one;
    const ready = video.readyState >= 2 && video.videoWidth;
    if (player.playing) {
      const drift = video.currentTime - seconds;
      if (video.paused && ready && !video.seeking) { if (Math.abs(drift) > 0.06) seek(one, seconds); video.playbackRate = Math.min(16, Math.max(0.0625, item.speed)); video.play().catch(() => {}); } else if (!video.seeking && Math.abs(drift) > 0.22) seek(one, seconds + 0.05);
      else if (!video.paused) video.playbackRate = Math.min(16, Math.max(0.0625, item.speed * (Math.abs(drift) > 0.03 ? 1 - Math.max(-0.12, Math.min(0.12, drift)) : 1)));
    } else { if (!video.paused) video.pause(); seek(one, Math.min(media.dur - 0.02, seconds + 0.004)); }
    if (ready && !(video.seeking && last.has(item.id))) {
      if (!video.seeking || !player.playing) last.set(item.id, true);
      return { image: video, w: video.videoWidth, h: video.videoHeight };
    }
    return ready ? { image: video, w: video.videoWidth, h: video.videoHeight } : stand(item, seconds);
  },
  empty(ctx, box) { ctx.fillStyle = '#1D201F'; ctx.fillRect(box.x, box.y, box.w, box.h); },
};

/** 곧 나올 조각을 미리 찾아 둬서 컷에서 멈칫하지 않게 한다 */
function ahead() {
  const p = S.project;
  const soon = [...mainOf(p), ...onLane(p, 'over')].filter((item) => item.at > player.f && item.at < player.f + p.fps * 4 && p.media[item.media]?.kind === 'video').slice(0, 3);
  for (const item of soon) { const one = reel(item); if (one.video.paused) seek(one, item.in + 0.004); }
  for (const [id, one] of reels) { const item = p.items[id]; if (!one.video.paused && (!item || player.f < item.at - 1 || player.f >= end(item) + 1)) one.video.pause(); }
}

let queued = false;
export function paintSoon() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; paint(); });
}
export function paint() {
  const { canvas } = player;
  const p = S.project;
  if (!canvas || !p) return;
  const box = canvas.parentElement.getBoundingClientRect();
  if (box.width < 4) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const scale = Math.min(1, (box.width * ratio) / p.w);
  const [w, h] = [Math.round(p.w * scale), Math.round(p.h * scale)];
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  env.scale = scale;
  const whole = total(p);
  if (!whole && !Object.keys(p.items).length) { ctx.fillStyle = p.bg; ctx.fillRect(0, 0, p.w, p.h); return; }
  draw(ctx, player.trial ? tried(p) : p, Math.min(Math.max(0, whole - 1), Math.max(0, Math.floor(player.f + 0.001))), env);
}
/** 손으로 끌고 있는 동안의 모습. 놓기 전까지는 프로젝트를 고치지 않는다 */
const tried = (p) => ({ ...p, items: Object.fromEntries(Object.entries(p.items).map(([id, item]) => [id, player.trial[id] ? { ...item, ...player.trial[id] } : item])) });
player.hide = (ids) => { env.hide = ids?.length ? new Set(ids) : null; paintSoon(); };

// 소리 -----------------------------------------------------------------------

let audio = null;
let out = null;
let origin = 0; // 이 시각(audio.currentTime)에
let base = 0; // 이 장이었다
const PIECE = 15; // 긴 소리는 15초씩 나눠 받는다
const AHEAD = 40; // 앞으로 이만큼(초)의 소리를 미리 맞춰 둔다
const KEEP = 420; // 들고 있을 소리의 길이(초)
const buffers = new Map(); // 구간 → { dur, got }
let live = [];
let turn = null; // 이번 재생에서 이미 맞춰 둔 소리들
let pumping;

function sound() {
  if (!audio) { audio = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 }); out = audio.createDynamicsCompressor(); out.threshold.value = -6; out.ratio.value = 12; out.attack.value = 0.003; out.release.value = 0.12; const up = audio.createGain(); up.gain.value = 1.25; up.connect(out); out.connect(audio.destination); out.input = up; }
  return audio;
}
function load(part) {
  const media = S.project.media[part.media];
  const stop = part.in + part.dur * part.speed;
  const key = media.lib ? media.key : `${media.key}|${part.in.toFixed(3)}|${stop.toFixed(3)}|${part.speed}`;
  if (!buffers.has(key)) {
    const url = media.lib ? `/media/${media.id}` : `/sound/${media.id}?from=${part.in.toFixed(3)}&to=${stop.toFixed(3)}&speed=${part.speed}`;
    const got = fetch(url).then((answer) => { if (!answer.ok) throw new Error('소리 없음'); return answer.arrayBuffer(); }).then((data) => sound().decodeAudioData(data)).catch(() => { buffers.delete(key); return null; });
    buffers.set(key, { dur: media.lib ? media.dur : part.dur, got });
    let held = 0;
    for (const one of buffers.values()) held += one.dur;
    for (const [old, one] of buffers) { if (held <= KEEP || old === key) break; held -= one.dur; buffers.delete(old); }
  }
  return buffers.get(key).got.then((buffer) => buffer && { buffer, skip: media.lib ? part.in : 0 });
}
/** 지금 프로젝트의 소리들. 긴 것은 토막으로 나눈다. 크기를 바꾸는 점(points)은 완성본의 시각이라 토막마다 그대로 쓴다 */
function planNow() {
  const out = [];
  for (const part of plan(S.project, talking(S.project, speechNow(), wordList()))) {
    if (S.project.media[part.media]?.lib || part.dur <= PIECE * 1.5 || (part.speed !== 1 && part.dur < 120)) { out.push(part); continue; }
    for (let off = 0; off < part.dur - 0.001; off += PIECE) out.push({ ...part, in: part.in + off * part.speed, at: part.at + off, dur: Math.min(PIECE, part.dur - off) });
  }
  return out;
}
const levelOf = (points, s) => { if (s <= points[0][0]) return points[0][1]; for (let i = 1; i < points.length; i += 1) if (s <= points[i][0]) { const [[a, x], [b, y]] = [points[i - 1], points[i]]; return b === a ? y : x + ((y - x) * (s - a)) / (b - a); } return points.at(-1)[1]; };

function start(part, mine) {
  load(part).then((got) => {
    if (!got || turn !== mine || !player.playing) return;
    const { fps } = S.project;
    const t = origin + part.at - base / fps;
    const late = Math.max(0, audio.currentTime + 0.01 - t);
    if (late >= part.dur) return;
    const node = audio.createBufferSource();
    node.buffer = got.buffer;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(levelOf(part.points, part.at + late), t + late);
    for (const [s, value] of part.points) if (s > part.at + late) gain.gain.linearRampToValueAtTime(value, origin + s - base / fps);
    node.connect(gain).connect(out.input);
    node.start(t + late, got.skip + late, part.dur - late);
    live.push(node);
    node.onended = () => { live = live.filter((one) => one !== node); };
  });
}
/** 앞으로 날 소리를 맞춰 둔다. 재생하는 동안 조금씩 이어서 한다 */
function pump() {
  clearTimeout(pumping);
  if (!turn || !player.playing) return;
  const now = player.f / S.project.fps;
  for (const part of planNow()) {
    if (part.at + part.dur <= now || part.at > now + AHEAD) continue;
    const key = `${part.id}|${part.at.toFixed(3)}`;
    if (turn.has(key)) continue;
    turn.add(key);
    start(part, turn);
  }
  pumping = setTimeout(pump, 8000);
}
function schedule() { turn = new Set(); pump(); }
function hush() { turn = null; clearTimeout(pumping); for (const node of live) { try { node.stop(); } catch { /* 아직 시작하지 않은 소리 */ } } live = []; }

/** 재생하기 전에 소리를 미리 받아 둔다 */
let warmTimer;
export function warm() {
  clearTimeout(warmTimer);
  warmTimer = setTimeout(() => {
    if (!S.project || !total(S.project)) return;
    const now = player.f / S.project.fps;
    planNow().filter((part) => part.at + part.dur > now && part.at < now + 30).forEach(load);
    if (!player.playing) ahead();
  }, 500);
}

// 움직이기 --------------------------------------------------------------------

function loop() {
  if (!player.playing) return;
  const p = S.project;
  const whole = total(p);
  player.f = base + Math.max(0, audio.currentTime - origin) * p.fps;
  if (player.f >= whole) { player.f = whole; pause(); go(whole - 1); return; }
  if (Math.floor(player.f) !== player.drawn) { player.drawn = Math.floor(player.f); paint(); ahead(); }
  tick();
  requestAnimationFrame(loop);
}
export async function play() {
  const p = S.project;
  if (!p || !total(p) || player.playing) return;
  if (player.f >= total(p) - 1.5) player.f = 0;
  sound();
  if (audio.state !== 'running') await audio.resume();
  player.playing = true;
  player.drawn = -1;
  const now = player.f / p.fps;
  await Promise.race([Promise.all(planNow().filter((part) => part.at < now + 0.6 && part.at + part.dur > now).map(load)), new Promise((resolve) => { setTimeout(resolve, 700); })]);
  if (!player.playing) return;
  base = player.f;
  origin = audio.currentTime + 0.04;
  schedule();
  requestAnimationFrame(loop);
  tick();
}
export function pause() {
  if (!player.playing) return;
  player.playing = false;
  hush();
  for (const one of reels.values()) one.video.pause();
  paintSoon();
  tick();
}
export const toggle = () => (player.playing ? pause() : play());
/** 그 장으로 간다 */
export function go(f, { keep = false } = {}) {
  const whole = S.project ? total(S.project) : 0;
  const to = Math.min(Math.max(0, whole - 1), Math.max(0, keep ? f : Math.round(f)));
  const was = player.playing;
  if (was) { hush(); base = to; origin = audio.currentTime + 0.03; player.f = to; schedule(); } else player.f = to;
  paintSoon();
  tick();
  if (!was) warm();
}

let view = 0;
player.onTick(() => { // 에이전트가 사람이 보는 곳을 알 수 있게 가끔 알려 준다
  const now = Date.now();
  clearTimeout(player.report);
  const send = () => fetch('/api/view', { method: 'POST', headers: { 'x-youtubeedit': '1', 'content-type': 'application/json' }, body: JSON.stringify({ at: Math.round(player.f), ids: S.select, playing: player.playing }) }).catch(() => {});
  if (now - view > 1500) { view = now; send(); } else player.report = setTimeout(() => { view = Date.now(); send(); }, 400);
});

onEdit(({ op, fresh }) => {
  const p = S.project;
  if (fresh) { pause(); player.f = 0; reels.clear(); last.clear(); }
  for (const id of [...reels.keys()]) if (!p.items[id]) { reels.get(id).video.pause(); }
  const whole = total(p);
  if (player.f > whole) player.f = Math.max(0, whole - 1);
  if (player.playing && !['style', 'frame'].includes(op.type)) { hush(); base = player.f; origin = audio.currentTime; schedule(); }
  paintSoon();
  tick();
  warm();
});
watch(['gear', 'words'], () => { paintSoon(); warm(); });

/** 글꼴이 준비되기 전에 그리면 다른 글씨로 나온다 */
export async function loadFonts() {
  await Promise.all(FONTS.flatMap(({ family, weights }) => Object.keys(weights).map((weight) => document.fonts.load(`${weight} 40px "${family}"`, '가나다').catch(() => {}))));
  paintSoon();
}
export { isVideo, sourceAt };
