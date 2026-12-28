// 색연필. 에이전트마다 한 자루씩 있다. 쉴 때는 위의 연필꽂이에 꽂혀 있고, 일할 때는 만지는 자리로 날아가 표시를 남긴다.
// 서버가 "이제 여기를 만진다"고 알리고 잠깐 기다렸다가 실제로 고치기 때문에, 표시가 먼저 그려지고 곧바로 조각이 바뀐다.
import { mainOf, total } from '/shared/project.js';
import { html, useEffect, useRef } from './h.js';
import { go, player } from './player.js';
import { COLORS, NAMES, S, onAct, set, watch } from './store.js';
import { geo } from './timeline.js';

export const ROLES = Object.keys(COLORS);
const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const pens = Object.fromEntries(ROLES.map((role) => [role, { role, el: null, tag: null, load: null, x: 0, y: 0, from: { x: 0, y: 0 }, aim: null, t0: 0, dur: 1, arc: 0, rest: true, last: 0, text: '' }]));
let marks = [];
let sheet = null;
let ticking = false;

// 화면(미리보기)의 자리 ------------------------------------------------------------

export const stage = {
  el: null,
  /** 1080x1920 속의 자리를 창의 자리로 */
  spot(x, y) {
    const box = stage.el?.getBoundingClientRect();
    if (!box || !S.project) return null;
    return { x: box.left + (x / S.project.w) * box.width, y: box.top + (y / S.project.h) * box.height, k: box.width / S.project.w };
  },
  rect(r) {
    const a = stage.spot(r.x, r.y);
    return a && { left: a.x, top: a.y, width: r.w * a.k, height: r.h * a.k };
  },
};

const find = (selector) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
const middle = (box) => box && { x: box.left + box.width / 2, y: box.top + box.height / 2 };
const inBench = (point) => { // 타임라인 밖으로 밀려난 자리는 가장자리에 붙인다
  const box = geo.box();
  if (!box || !point) return point;
  return { ...point, x: Math.min(box.right - 6, Math.max(box.left + 4, point.x)), y: Math.min(box.bottom - 4, Math.max(box.top + 10, point.y)) };
};
const laneBox = (lane) => geo.lane(lane) ?? geo.lane('main');
const wave = (t, speed = 1) => (calm ? 0 : Math.sin(t * 0.006 * speed));

/** 만질 자리 → 연필 끝이 가 있을 곳을 돌려주는 함수. 스크롤하거나 크기가 바뀌어도 따라간다. t는 도착하고 지난 시간 */
function aimAt(spot, act) {
  switch (spot?.kind) {
    case 'lanes': return (t) => { const box = geo.box(); if (!box) return null; const k = Math.min(1, t / 900); return { x: box.left + 30 + (Math.min(box.width, total(S.project) * S.zoom) - 60) * (0.1 + 0.8 * k), y: laneBox('main')?.top + 20 + wave(t) * 10 }; };
    case 'span': return (t) => {
      const box = spot.lane === 'all' ? geo.box() : laneBox(spot.lane);
      if (!box) return null;
      const [a, b] = [geo.x(spot.at), geo.x(spot.to)];
      const k = act.verb === 'write' ? Math.min(1, t / Math.max(120, act.ms * 0.5)) : act.verb === 'erase' ? 0.5 + 0.42 * Math.sin(t * 0.03) : 0.5;
      return inBench({ x: a + Math.max(4, Math.min(b - a, geo.box().width)) * k, y: box.top + Math.min(box.height, spot.lane === 'all' ? 200 : 80) * (act.verb === 'write' ? 0.72 : 0.6) + (act.verb === 'erase' ? Math.cos(t * 0.047) * 7 : 0) });
    };
    case 'item': return () => { const box = geo.block(spot.id); if (!box) return null; const x = spot.edge === 'end' ? box.right - (spot.cut ?? 0) * S.zoom : spot.edge === 'start' ? box.left + (spot.cut ?? 0) * S.zoom : box.left + box.width / 2; return inBench({ x, y: box.top + box.height * (spot.edge ? 0.86 : 0.62) }); };
    case 'items': return (t) => { const id = spot.ids[Math.min(spot.ids.length - 1, Math.floor((t / Math.max(1, act.ms)) * spot.ids.length))]; const box = geo.block(id) ?? geo.block(spot.ids[0]); return box ? inBench({ x: box.left + box.width / 2 + Math.sin(t * 0.03) * 9, y: box.top + box.height / 2 }) : null; };
    case 'time': return () => { const box = laneBox(spot.lane); return box && inBench({ x: geo.x(spot.at), y: box.top + box.height * 0.86 }); };
    case 'lane': return () => { const box = laneBox(spot.lane); return box && inBench({ x: box.left + 90, y: box.top + box.height / 2 }); };
    case 'stage': return (t) => {
      const p = S.project;
      if (act.verb === 'look') return stage.spot(p.w * (0.5 + 0.3 * wave(t, 0.55)), p.win.y + p.win.h * (0.45 + 0.16 * wave(t, 0.85)));
      if (spot.rect) { const r = spot.rect; const k = Math.min(1, t / Math.max(160, act.ms * 0.6)) * Math.PI * 2 - Math.PI / 2; return stage.spot(r.x + r.w / 2 + (r.w / 2) * Math.cos(k), r.y + r.h / 2 + (r.h / 2) * Math.sin(k)); }
      if (spot.part) { const y = spot.part === 'title' ? p.styles.title.lines[0].y : p.styles[spot.part].y; return stage.spot(p.w * (0.3 + 0.4 * Math.min(1, t / Math.max(200, act.ms * 0.6))), y + 40); }
      if (act.verb === 'frame') return stage.spot(p.win.x + p.win.w * 0.8, p.win.y + p.win.h * 0.8);
      return stage.spot(p.w * 0.62, p.win.y + p.win.h * 0.6);
    };
    case 'media': return (t) => { const box = find(`[data-media="${spot.id}"]`) ?? find('[data-tab="media"]'); if (!box) return null; const long = S.project.media[spot.id]?.dur || 1; const k = (spot.from + (spot.to - spot.from) * Math.min(1, t / 800)) / long; return { x: box.left + 8 + (box.width - 16) * Math.min(1, Math.max(0, k)), y: box.top + Math.min(box.height * 0.5, 60) }; };
    case 'words': return () => { const box = find('.line.reading') ?? find('[data-tab="script"]'); return box && { x: box.left + Math.min(box.width * 0.7, 180), y: box.top + box.height * 0.75 }; };
    case 'panel': return () => middle(find(`[data-tab="${spot.name}"]`));
    case 'crew': return () => { const box = find(`[data-slot="${spot.role}"]`); return box && { x: box.left + 34, y: box.bottom - 10 }; };
    default: return null;
  }
}
const home = (role) => () => { const box = find(`[data-slot="${role}"] .hole`); return box && { x: box.left + box.width / 2, y: box.bottom - 4 }; };

// 손으로 그은 자국 ------------------------------------------------------------------

const noise = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) - 0.5; };
/** 크레용처럼 살짝 떨리는 선. part만큼만 긋는다 */
function scrawl(ctx, points, { color, width = 3.4, part = 1, seed = 1, shake = 1.6 }) {
  if (points.length < 2 || part <= 0) return;
  const total = points.length - 1;
  const upto = total * Math.min(1, part);
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let pass = 0; pass < 2; pass += 1) {
    ctx.beginPath();
    ctx.lineWidth = pass ? width * 0.45 : width;
    const keep = ctx.globalAlpha;
    if (pass) ctx.globalAlpha = keep * 0.55;
    const off = pass ? width * 0.42 : 0;
    for (let i = 0; i <= Math.ceil(upto); i += 1) {
      const a = points[Math.min(total, i)];
      const b = i > upto ? points[i - 1] : a;
      const k = i > upto ? 1 - (i - upto) : 1;
      const x = b.x + (a.x - b.x) * k + noise(seed + i * 1.7 + pass * 9) * shake + off;
      const y = b.y + (a.y - b.y) * k + noise(seed + i * 2.3 + 40 + pass * 5) * shake - off;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.globalAlpha = keep;
  }
}
const path = (count, fn) => Array.from({ length: count + 1 }, (_, i) => fn(i / count));
const straight = (a, b, count = 7) => path(count, (k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }));
const ring = (box, pad = 5) => path(34, (k) => { const turn = -2.2 + k * Math.PI * 2.16; const swell = 1 + k * 0.05; return { x: box.left + box.width / 2 + (box.width / 2 + pad) * swell * Math.cos(turn), y: box.top + box.height / 2 + (box.height / 2 + pad) * swell * Math.sin(turn) }; });
const frameOf = (box, pad = 0) => { const [l, t, r, b] = [box.left - pad, box.top - pad, box.left + box.width + pad, box.top + box.height + pad]; return [...straight({ x: l, y: t }, { x: r, y: t }, 8), ...straight({ x: r, y: t }, { x: r, y: b }, 8), ...straight({ x: r, y: b }, { x: l, y: b }, 8), ...straight({ x: l, y: b }, { x: l, y: t - 3 }, 8)]; };
const clipBench = (ctx) => { const box = geo.box(); if (box) { ctx.beginPath(); ctx.rect(box.left, box.top + 22, box.width, box.height - 22); ctx.clip(); } };

/** 하는 일에 따라 다른 자국 → { draw(ctx, 그은 만큼 0~1), stay: 다 긋고 남아 있을 시간 } */
function markOf(act, color, seed) {
  const { spot, verb } = act;
  const line = (points, more) => (ctx, part) => scrawl(ctx, points(), { color, part, seed, ...more });
  if (spot?.kind === 'span' && verb === 'erase') return { stay: 260, draw: (ctx, part) => {
    clipBench(ctx);
    const box = spot.lane === 'all' ? geo.box() : laneBox(spot.lane);
    if (!box) return;
    const [a, b] = [geo.x(spot.at), geo.x(spot.to)];
    const [top, tall] = spot.lane === 'all' ? [box.top + 24, box.height - 30] : [box.top, box.height];
    ctx.save(); ctx.globalAlpha *= 0.16; ctx.fillStyle = color; ctx.fillRect(a, top, b - a, tall); ctx.restore();
    const turns = Math.max(5, Math.min(26, Math.round((b - a) / 11)));
    scrawl(ctx, path(turns, (k) => ({ x: a + (b - a) * k, y: top + (Math.round(k * turns) % 2 ? tall - 4 : 4) })), { color, part, seed, width: 3.2 });
  } };
  if (spot?.kind === 'items' && verb === 'erase') return { stay: 200, draw: (ctx, part) => { clipBench(ctx); spot.ids.slice(0, 60).forEach((id, i) => { const box = geo.block(id); if (box) scrawl(ctx, path(6, (k) => ({ x: box.left + box.width * k, y: box.top + (Math.round(k * 6) % 2 ? box.height - 3 : 3) })), { color, part: Math.min(1, part * spot.ids.length - i), seed: seed + i, width: 2.6 }); }); } };
  if (spot?.kind === 'item' && spot.edge) return { stay: 260, draw: (ctx, part) => { // 잘라 낼 만큼 칠하고, 자를 자리에 세로선을 긋는다
    clipBench(ctx);
    const box = geo.block(spot.id);
    if (!box) return;
    const wide = (spot.cut ?? 0) * S.zoom;
    const x = spot.edge === 'end' ? box.right - wide : box.left + wide;
    if (wide > 3) { const [a, b] = spot.edge === 'end' ? [x, box.right] : [box.left, x]; scrawl(ctx, path(Math.max(3, Math.round(wide / 9)), (k) => ({ x: a + (b - a) * k, y: box.top + (Math.round(k * Math.max(3, Math.round(wide / 9))) % 2 ? box.height - 5 : 5) })), { color, part: part * 2 - 0.7, seed, width: 2.4 }); }
    scrawl(ctx, straight({ x: x + 1, y: box.top - 9 }, { x: x - 1, y: box.bottom + 9 }), { color, part: part * 1.7, seed, width: 3.8 });
  } };
  if (spot?.kind === 'time' && verb === 'cut') return { stay: 320, draw: (ctx, part) => { clipBench(ctx); const box = laneBox(spot.lane); if (box) scrawl(ctx, straight({ x: geo.x(spot.at) + 1, y: box.top - 10 }, { x: geo.x(spot.at) - 1, y: box.bottom + 10 }), { color, part, seed, width: 3.8 }); } };
  if (spot?.kind === 'item' && ['speed', 'volume', 'touch', 'swap', 'move', 'rewrite'].includes(verb)) return { stay: 420, draw: (ctx, part) => { clipBench(ctx); const box = geo.block(spot.id); if (!box) return; if (verb === 'rewrite') scrawl(ctx, straight({ x: box.left + 4, y: box.top + box.height / 2 }, { x: box.right - 4, y: box.top + box.height / 2 }, 9), { color, part, seed, width: 2.6 }); else scrawl(ctx, ring(box, 5), { color, part, seed, width: 2.8 }); } };
  if (spot?.kind === 'stage' && spot.rect) return { stay: 120, draw: line(() => { const box = stage.rect(spot.rect); return box ? ring(box, 3) : []; }, { width: 3.4 }) };
  if (spot?.kind === 'stage' && spot.part) return { stay: 700, draw: line(() => { const p = S.project; const y = spot.part === 'title' ? p.styles.title.lines.at(-1).y + 74 : p.styles[spot.part].y + 62; const a = stage.spot(p.w * 0.24, y); const b = stage.spot(p.w * 0.76, y + 6); return a ? straight(a, b, 12) : []; }, { width: 3.4 }) };
  if (spot?.kind === 'stage' && verb === 'frame') return { stay: 420, draw: (ctx, part) => { // 새로 잡을 화면만큼 틀이 좁혀진다
    const { win } = S.project;
    const shrink = 0.5 - 0.5 / (1.28 * (0.8 + 0.2 * part) + 0.02);
    const box = stage.rect({ x: win.x + win.w * shrink * part, y: win.y + win.h * shrink * part, w: win.w * (1 - shrink * 2 * part), h: win.h * (1 - shrink * 2 * part) });
    if (!box) return;
    const c = Math.min(26, box.width * 0.18);
    const [l, t, r, b] = [box.left + 3, box.top + 3, box.left + box.width - 3, box.top + box.height - 3];
    for (const [x, y, dx, dy] of [[l, t, 1, 1], [r, t, -1, 1], [r, b, -1, -1], [l, b, 1, -1]]) scrawl(ctx, [{ x: x + dx * c, y }, { x: x + (dx * c) / 2, y }, { x, y }, { x, y: y + (dy * c) / 2 }, { x, y: y + dy * c }], { color, seed: seed + x, width: 3.4 });
  } };
  if (spot?.kind === 'stage' && verb === 'look') return { stay: 500, draw: line(() => { const box = stage.rect(S.project.win); return box ? frameOf(box, -4) : []; }, { width: 2.6 }) };
  if (spot?.kind === 'media') return { stay: 500, draw: line(() => { const box = find(`[data-media="${spot.id}"]`); return box ? frameOf({ left: box.left + 2, top: box.top + 2, width: box.width - 4, height: Math.min(box.height - 4, 100) }) : []; }, { width: 2.6 }) };
  if (spot?.kind === 'crew') return { stay: 380, draw: line(() => { const box = find(`[data-slot="${spot.role}"]`); return box ? straight({ x: box.left + 36, y: box.bottom - 9 }, { x: box.left + Math.min(box.width - 10, 96), y: box.bottom - 9 }, 6) : []; }, { width: 3 }) };
  if (spot?.kind === 'lanes' && verb === 'undo') return { stay: 300, draw: line(() => { const box = laneBox('main'); return box ? path(20, (k) => ({ x: box.left + 150 - 60 * Math.cos(k * 4.4), y: box.top + box.height / 2 - 20 * Math.sin(k * 4.4) })) : []; }) };
  return null;
}

/** 자막을 적는 동안 놓일 자리에 글이 한 글자씩 보인다 */
function letters(ctx, one, now) {
  const { act, color } = one;
  const { spot } = act;
  const box = spot.kind === 'item' ? geo.block(spot.id) : spot.kind === 'span' ? laneBox(spot.lane) : null;
  if (!box) return;
  const left = spot.kind === 'item' ? box.left : geo.x(spot.at);
  const wide = spot.kind === 'item' ? box.width : Math.max(8, (spot.to - spot.at) * S.zoom - 1);
  const tall = Math.min(box.height, 28);
  const part = Math.min(1, (now - one.t0) / one.ink);
  const text = act.typed.replaceAll('\n', ' / ');
  clipBench(ctx);
  ctx.fillStyle = '#1B1E1D';
  ctx.fillRect(left, box.top, wide, tall);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(left + 0.75, box.top + 0.75, wide - 1.5, tall - 1.5);
  ctx.beginPath(); ctx.rect(left, box.top, wide, tall); ctx.clip();
  ctx.fillStyle = color;
  ctx.font = '500 12px "Plex KR"';
  ctx.textBaseline = 'middle';
  ctx.fillText([...text].slice(0, Math.ceil([...text].length * part)).join(''), left + 7, box.top + tall / 2 + 0.5);
}

// 움직이기 ------------------------------------------------------------------------

const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
function fly(pen, aim, dur, { arc = null } = {}) {
  if (!aim) return;
  const now = performance.now();
  pen.from = { x: pen.x, y: pen.y };
  pen.aim = aim;
  [pen.last_x, pen.last_y] = [Infinity, Infinity];
  pen.t0 = now;
  pen.dur = Math.max(1, calm ? 1 : dur);
  const to = aim(0);
  const far = to ? Math.hypot(to.x - pen.x, to.y - pen.y) : 0;
  pen.arc = arc ?? Math.min(70, far * 0.13) * (pen.x < (to?.x ?? 0) ? -1 : 1);
  spin();
}
function spin() { if (!ticking) { ticking = true; requestAnimationFrame(tick); } }

function tick() {
  ticking = false;
  const now = performance.now();
  let alive = false;
  for (const pen of Object.values(pens)) {
    if (!pen.el || !pen.aim) continue;
    const t = now - pen.t0;
    const k = Math.min(1, t / pen.dur);
    const to = pen.aim(Math.max(0, t - pen.dur)) ?? { x: pen.x, y: pen.y };
    const e = ease(k);
    const [dx, dy] = [to.x - pen.from.x, to.y - pen.from.y];
    const far = Math.hypot(dx, dy) || 1;
    const bow = Math.sin(Math.PI * e) * pen.arc;
    pen.x = pen.from.x + dx * e + (-dy / far) * bow * -1;
    pen.y = pen.from.y + dy * e + (dx / far) * bow;
    if (k >= 1) {
      if (Number.isFinite(pen.last_x) && Math.hypot(to.x - pen.last_x, to.y - pen.last_y) > 150 && !calm) { fly(pen, pen.aim, 260); alive = true; } // 짚던 자리가 멀리 옮겨 갔으면 따라 날아간다
      else { pen.x = to.x; pen.y = to.y; }
      [pen.last_x, pen.last_y] = [to.x, to.y];
    }
    pen.el.style.transform = `translate(${pen.x.toFixed(1)}px, ${pen.y.toFixed(1)}px)`;
    pen.el.classList.toggle('press', k >= 1 && !pen.rest && now - pen.last < 900);
    pen.tag.classList.toggle('flip', pen.x > window.innerWidth - 270);
    if (k < 1 || (!pen.rest && now - pen.last < 1600)) alive = true;
  }
  const ctx = sheet?.getContext('2d');
  if (ctx) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(window.innerWidth * ratio), Math.round(window.innerHeight * ratio)];
    if (sheet.width !== w || sheet.height !== h) { sheet.width = w; sheet.height = h; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    marks = marks.filter((one) => now < one.end);
    for (const one of marks) {
      if (now < one.t0) continue;
      ctx.save();
      ctx.scale(ratio, ratio);
      const left = one.end - now;
      ctx.globalAlpha = Math.min(0.94, Math.max(0, left / 220));
      if (one.typed) letters(ctx, one, now); else one.draw(ctx, Math.min(1, (now - one.t0) / one.ink));
      ctx.restore();
    }
    if (marks.length) alive = true;
  }
  if (alive) spin();
}

function label(pen, text) {
  if (pen.text === text) return;
  pen.text = text;
  if (pen.tag) pen.tag.lastElementChild.textContent = text;
}
function settle(pen) { // 연필꽂이로 돌아간다
  if (pen.rest || !pen.el) return;
  pen.rest = true;
  pen.el.classList.add('rest');
  pen.load.hidden = true;
  fly(pen, home(pen.role), 520);
}

// 따라 보기 -------------------------------------------------------------------------

let touched = 0; // 사람이 마지막으로 편집에 손댄 때
let shelfTouched = 0;
let leader = { by: '', until: 0 };
let asked = { role: '', until: 0 }; // 방금 내가 시킨 에이전트. 내 말대로 고쳐지는 순간을 놓치지 않게 가장 먼저 따라간다
export function handsOn(event) {
  if (event?.target?.closest?.('.orders')) return; // 말을 적는 것은 편집에 손대는 것이 아니다
  touched = performance.now();
  if (event?.target?.closest?.('.shelf')) shelfTouched = touched;
}
export function watchFor(role) {
  touched = 0;
  shelfTouched = 0;
  leader = { by: role, until: 0 };
  asked = { role, until: performance.now() + 20000 };
}
const quiet = () => performance.now() - touched > 2600 && !player.playing && !S.dragging; // 사람이 만지고 있으면 화면을 옮기지 않는다
/** 여럿이 한꺼번에 일할 때 화면이 정신없이 튀지 않게, 한 사람을 잠깐씩은 이어서 따라간다 */
function followed(act) {
  if (!S.follow) return false;
  const now = performance.now();
  if (S.focus) return act.by === S.focus;
  const mine = asked.role === act.by && now < asked.until;
  if (leader.by !== act.by && !mine && now < leader.until) return false;
  leader = { by: act.by, until: now + act.ms + (mine ? 2600 : 900) };
  return true;
}
function follow(act) {
  const { spot } = act;
  const now = performance.now();
  const lane = spot?.kind === 'span' ? spot.lane : spot?.kind === 'lane' ? spot.lane : act.also?.kind === 'span' ? act.also.lane : spot?.kind === 'time' ? spot.lane : null;
  if (lane && lane !== 'all') set({ hot: lane });
  if (!followed(act)) return;
  const p = S.project;
  if (now - shelfTouched > 6000) {
    const tab = { words: 'script', media: 'media', panel: 'sounds' }[spot?.kind];
    if (tab && S.tab !== tab) set({ tab });
    if (spot?.kind === 'words') set({ reading: { id: spot.id, from: spot.from, by: act.by } }); // 사람이 고른 재료는 건드리지 않는다
  }
  if (!quiet()) return;
  flip += 1;
  let at = null;
  if (spot?.kind === 'span') at = act.verb === 'erase' ? spot.at : spot.at + (spot.to - spot.at) * (spot.lane === 'main' ? 0.3 : 0.5);
  else if (spot?.kind === 'item') { const item = p.items[spot.id]; if (item) at = spot.edge === 'end' ? item.at + item.len - (spot.cut ?? 0) - 1 : spot.edge === 'start' ? item.at + (spot.cut ?? 0) : item.at + item.len / 2; } else if (spot?.kind === 'items') at = p.items[spot.ids[0]]?.at;
  else if (spot?.kind === 'time') at = spot.at;
  else if (spot?.kind === 'stage' && spot.at !== undefined) at = act.also?.kind === 'span' && act.also.lane === 'title' ? player.f : spot.at + (spot.rect ? 8 : 0);
  if (at === null || at === undefined) return;
  geo.show(at, spot.to ?? at);
  const whole = total(p);
  if (whole && (at < whole || spot.lane !== 'main')) go(Math.min(at, whole - 1)); else if (spot.lane === 'main') set({ after: { by: act.by, at } }); // 놓고 나면 그 자리로 간다
}

let flip = 0;
/** 에이전트가 편집본의 여러 장면을 볼 때, 화면도 그 장면들을 차례로 넘겨 보여 준다 */
function leaf(peek) {
  if (peek?.what !== 'cut' || !(peek.at?.length > 1) || !S.follow || !quiet() || (S.focus ? S.focus !== peek.by : leader.by !== peek.by)) return;
  const mine = (flip += 1);
  const beat = Math.min(170, 1300 / peek.at.length);
  peek.at.forEach((f, i) => setTimeout(() => { if (mine === flip && quiet()) go(f); }, i * beat));
}

function receive(raw) {
  const pen = pens[raw.by];
  if (!pen?.el || !S.project) return;
  const now = performance.now();
  follow(raw);
  let act = raw;
  // 화면이 다른 순간을 보여 주고 있으면 거기에 그리지 않는다. 대신 타임라인의 그 자리를 짚는다
  if (raw.spot?.kind === 'stage' && raw.spot.at !== undefined && raw.spot.part !== 'title' && Math.abs(player.f - raw.spot.at) > S.project.fps * 0.8) act = { ...raw, spot: raw.also ?? { kind: 'time', lane: 'main', at: raw.spot.at } };
  pen.last = now + act.ms;
  pen.rest = false;
  pen.el.classList.remove('rest', 'wonder');
  label(pen, act.text);
  const thumb = act.carry && S.gear[act.carry.id]?.strip;
  if (thumb) {
    const media = S.project.media[act.carry.id];
    const k = Math.min(thumb.count - 1, Math.round((act.carry.from ?? 0) / thumb.step));
    const scale = 96 / thumb.w;
    Object.assign(pen.load.style, { backgroundImage: `url(/strip/${media.key}.jpg)`, backgroundSize: `${thumb.w * thumb.cols * scale}px auto`, backgroundPosition: `-${(k % thumb.cols) * 96}px -${Math.floor(k / thumb.cols) * thumb.h * scale}px`, height: `${Math.round(thumb.h * scale)}px` });
    pen.load.hidden = false;
  } else pen.load.hidden = true;
  // 새 줄이 막 생겼을 수도 있어서 한 장 기다렸다가 자리를 잰다
  requestAnimationFrame(() => {
    const color = COLORS[act.by];
    const flight = Math.min(420, Math.max(50, act.ms * 0.58));
    if (act.verb === 'move' && act.to) { // 집어서 옮긴다
      fly(pen, aimAt(act.spot, act), flight * 0.7);
      setTimeout(() => fly(pen, aimAt(act.to, act), act.ms * 0.4, { arc: 0 }), flight * 0.75);
    } else {
      const here = aimAt(act.spot, act);
      const there = act.spot?.kind === 'stage' && act.spot.at !== undefined ? aimAt(act.also ?? { kind: 'time', lane: 'main', at: act.spot.at }, act) : null;
      const near = () => Math.abs(player.f - act.spot.at) <= S.project.fps * 0.8;
      fly(pen, there ? (t) => (near() ? here(t) : there(t)) : here, flight);
    }
    const seed = (act.id?.charCodeAt?.(0) ?? 1) * 3 + act.ms;
    const ink = Math.max(60, act.ms - flight);
    const t0 = performance.now() + flight * 0.86;
    const mark = markOf(act, color, seed);
    if (mark) marks.push({ by: act.by, t0, ink, end: t0 + ink + mark.stay, draw: mark.draw });
    if (act.typed && (act.spot.kind === 'item' || act.spot.kind === 'span')) marks.push({ by: act.by, t0, ink, end: t0 + ink + 130, typed: true, act, color });
    if (marks.length > 60) marks = marks.slice(-60);
    spin();
  });
}

function mood() { // 에이전트의 상태가 바뀔 때
  for (const worker of S.crew) {
    const pen = pens[worker.role];
    if (!pen?.el) continue;
    const { state, doing } = worker;
    const thinking = state === 'thinking' || state === 'starting';
    pen.el.classList.toggle('wonder', thinking);
    if (thinking && !pen.rest) label(pen, doing || '생각하는 중');
    if (['idle', 'off', 'waiting', 'error'].includes(state) && !pen.rest && !pen.nap) { pen.nap = setTimeout(() => { pen.nap = null; const now = S.crew.find((one) => one.role === pen.role); if (['idle', 'off', 'waiting', 'error'].includes(now?.state)) settle(pen); }, Math.max(350, pen.last - performance.now() + 500)); }
  }
}

export function Pencils() {
  const ref = useRef(null);
  const canvas = useRef(null);
  useEffect(() => {
    sheet = canvas.current;
    for (const role of ROLES) {
      const el = ref.current.querySelector(`[data-pen="${role}"]`);
      Object.assign(pens[role], { el, tag: el.querySelector('.tag'), load: el.querySelector('.carry') });
    }
    const place = () => { for (const pen of Object.values(pens)) if (pen.rest) { const to = home(pen.role)(); if (to) Object.assign(pen, { x: to.x, y: to.y, aim: home(pen.role), from: to, t0: 0, dur: 1, arc: 0 }); } spin(); };
    place();
    const later = setTimeout(place, 300);
    const lean = player.onTick(() => { if (Object.values(pens).some((pen) => !pen.rest)) spin(); });
    window.addEventListener('resize', place);
    document.fonts.ready.then(place);
    let seen = null;
    const off = [onAct(receive), watch(['peeks'], () => { const [now] = S.peeks; if (now && now.id !== seen) { seen = now.id; leaf(now); } }), watch(['crew'], mood), watch(['project'], () => { place(); const { after } = S; if (after && after.at < total(S.project)) { set({ after: null }); if (!player.playing && performance.now() - touched > 2600) { const clip = mainOf(S.project).find((one) => one.at <= after.at && one.at + one.len > after.at); go(clip ? clip.at + clip.len * 0.3 : after.at); } } })];
    for (const type of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(type, handsOn, { passive: true, capture: true });
    return () => { clearTimeout(later); window.removeEventListener('resize', place); for (const fn of [...off, lean]) fn(); };
  }, []);
  return html`<div class="over-all" ref=${ref} aria-hidden="true">
    <canvas ref=${canvas}></canvas>
    ${ROLES.map((role) => html`<div class="pencil rest" data-pen=${role} key=${role} style=${{ '--by': COLORS[role] }}>
      <div class="carry" hidden></div>
      <svg viewBox="0 0 16 54"><path d="M3 5h10v33H3z" fill=${COLORS[role]} /><path d="M3 5h3v33H3z" fill="#fff" opacity=".3" /><path d="M10.6 5H13v33h-2.4z" opacity=".2" /><path d="M3 5.5a5 3.4 0 0 1 10 0V9H3z" fill="#E9E5D8" /><path d="M3 38h10L9.8 48.4H6.2z" fill="#E9E5D8" /><path d="M6.2 48.4h3.6L8 54z" fill=${COLORS[role]} /></svg>
      <div class="tag"><b>${NAMES[role]}</b><span></span></div>
    </div>`)}
  </div>`;
}
