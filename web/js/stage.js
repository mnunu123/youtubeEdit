// 가운데 화면. 완성본의 모습이 보이고, 글씨와 화면을 손으로 끌어서 옮길 수 있다.
import { areas, camera, fitting } from '/shared/compose.js';
import { at, clock, end, mainOf, total } from '/shared/project.js';
import { html, useEffect, useLayoutEffect, useRef, useState } from './h.js';
import { icon } from './icons.js';
import { stage } from './pencils.js';
import { go, paintSoon, player } from './player.js';
import { COLORS, NAMES, S, edit, onEdit, set, use } from './store.js';

const ruler = document.createElement('canvas').getContext('2d'); // 글씨 크기를 잴 때만 쓴다
const spotsNow = () => (S.project ? areas(ruler, S.project, Math.min(Math.floor(player.f), Math.max(0, total(S.project) - 1))) : []);

function Glass() {
  use('project', 'select');
  const box = useRef(null);
  const canvas = useRef(null);
  const [size, resize] = useState({ w: 100, h: 180 });
  const [hold, lift] = useState(null);
  const p = S.project;

  useLayoutEffect(() => {
    const room = box.current.closest('.stage');
    const fit = () => { // 세로 영상은 양옆에 쪽지와 그림이 놓일 자리를 남긴다
      const wide = p.w > p.h;
      const [w, h] = [room.clientWidth - 32, room.clientHeight - 28 - (wide ? 88 : 0)];
      const k = Math.min((wide ? w : w * 0.62) / p.w, h / p.h);
      resize({ w: Math.max(20, Math.floor(p.w * k)), h: Math.max(20, Math.floor(p.h * k)) });
    };
    fit();
    const eye = new ResizeObserver(fit);
    eye.observe(room);
    return () => eye.disconnect();
  }, [p.w, p.h]);
  useLayoutEffect(() => { player.canvas = canvas.current; stage.el = box.current; paintSoon(); }, [size.w, size.h]);
  useEffect(() => { // 고른 글씨의 자리를 테두리로 보여 준다
    const show = () => {
      if (player.playing) { lift(null); return; }
      const spots = spotsNow().filter((spot) => S.select.includes(spot.id));
      if (!spots.length) { lift(null); return; }
      const [l, t] = [Math.min(...spots.map((s) => s.x)), Math.min(...spots.map((s) => s.y))];
      const [r, b] = [Math.max(...spots.map((s) => s.x + s.w)), Math.max(...spots.map((s) => s.y + s.h))];
      lift({ x: l - 10, y: t - 8, w: r - l + 20, h: b - t + 16 });
    };
    show();
    return player.onTick(show);
  });

  const point = (event) => { const r = box.current.getBoundingClientRect(); return { x: ((event.clientX - r.left) / r.width) * p.w, y: ((event.clientY - r.top) / r.height) * p.h }; };
  const press = (event) => {
    if (event.button !== 0) return;
    const start = point(event);
    const f = Math.floor(player.f);
    const hit = spotsNow().reverse().find((spot) => start.x > spot.x - 14 && start.x < spot.x + spot.w + 14 && start.y > spot.y - 14 && start.y < spot.y + spot.h + 14);
    const item = hit ? p.items[hit.id] : at(p, 'main', f)[0];
    if (!item) { set({ select: [] }); return; }
    set({ select: [item.id], tab: 'props', media: '' });
    if (item.lane === 'title' || (item.lane === 'graphic' && !item.rect)) return;
    event.preventDefault();
    let patch = null;
    const media = p.media[item.media];
    const move = (e) => {
      const now = point(e);
      const [dx, dy] = [now.x - start.x, now.y - start.y];
      if (!patch && Math.hypot(dx, dy) < 10) return;
      if (item.lane === 'caption') {
        const base = item.pos ?? { x: p.w / 2, y: p.styles[item.kind].y };
        let x = base.x + dx;
        if (Math.abs(x - p.w / 2) < 16) x = p.w / 2; // 가운데 가까이 가면 붙는다
        patch = { pos: { x, y: base.y + dy } };
      } else if (item.lane === 'graphic') patch = { rect: { ...item.rect, x: item.rect.x + dx, y: item.rect.y + dy }, ...(item.to ? { to: { x: item.to.x + dx, y: item.to.y + dy } } : {}) };
      else if (media?.w) {
        const cam = camera(p, item, f);
        const place = fitting(media, item.box ?? p.win, { ...cam, dx: 0, dy: 0 }, item.fit);
        const nudge = (value, d, long) => Math.min(1, Math.max(0, value - d / long));
        patch = { cam: { zoom: item.cam.zoom, x: nudge(item.cam.x, dx, place.w), y: nudge(item.cam.y, dy, place.h) } };
      }
      if (patch) { player.trial = { [item.id]: patch }; paintSoon(); }
    };
    const drop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      player.trial = null;
      if (patch) edit({ type: 'set', id: item.id, patch });
      paintSoon();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
  };
  const wheel = useRef(null);
  useEffect(() => { // 굴리면 화면을 당기고 푼다. 다 굴린 다음 한 번만 고친다
    const el = box.current;
    const turn = (event) => {
      event.preventDefault();
      const item = at(S.project, 'main', Math.floor(player.f))[0];
      if (!item?.media || player.playing) return;
      const base = player.trial?.[item.id]?.cam ?? item.cam;
      const cam = { ...base, zoom: Math.min(6, Math.max(1, Math.round(base.zoom * Math.exp(-event.deltaY * 0.0009) * 100) / 100)) };
      player.trial = { [item.id]: { cam } };
      paintSoon();
      clearTimeout(wheel.current);
      wheel.current = setTimeout(() => { player.trial = null; if (cam.zoom !== item.cam.zoom) edit({ type: 'set', id: item.id, patch: { cam } }); }, 260);
    };
    el.addEventListener('wheel', turn, { passive: false });
    return () => el.removeEventListener('wheel', turn);
  }, []);
  const type = () => { const [id] = S.select; if (S.project.items[id]?.text !== undefined || S.project.items[id]?.lines) requestAnimationFrame(() => document.querySelector('#words-of')?.select()); };

  const k = size.w / p.w;
  const blank = !Object.keys(p.items).length;
  return html`<div class="glass" ref=${box} style=${{ width: `${size.w}px`, height: `${size.h}px` }} onPointerDown=${press} onDblClick=${type}>
    <canvas ref=${canvas}></canvas>
    ${hold && html`<div class="hold" style=${{ left: `${hold.x * k}px`, top: `${hold.y * k}px`, width: `${hold.w * k}px`, height: `${hold.h * k}px` }}></div>`}
    ${blank && html`<div class="blank"><b>여기에 영상이 보입니다</b><span>재료를 넣고 오른쪽에서 시키면, 만들어지는 모습이 그대로 나옵니다.</span></div>`}
  </div>`;
}

/** 에이전트에게 맡긴 일을 적은 쪽지. 하는 중인 것이 아래에 온다 */
function Slips() {
  use('feed', 'crew');
  const tasks = S.feed.filter((entry) => entry.kind === 'task').slice(-6);
  const doing = tasks.filter((task) => task.state === 'doing');
  const done = tasks.filter((task) => task.state !== 'doing').slice(doing.length ? -Math.max(0, 3 - doing.length) : -2);
  const busy = S.crew.some((worker) => ['starting', 'thinking', 'working', 'waiting'].includes(worker.state));
  if (!busy && !doing.length) return html`<div class="slips"></div>`;
  return html`<div class="slips">${[...done, ...doing].map((task) => html`<div class=${`slip ${task.state === 'doing' ? '' : 'done'}`} key=${task.id} style=${{ '--by': COLORS[task.to] }}>
    <b>${NAMES[task.to]}<span>${task.state === 'doing' ? S.crew.find((worker) => worker.role === task.to)?.doing || '하는 중' : task.state === 'done' ? '끝' : '멈춤'}</span></b>
    <p>${task.state === 'doing' ? task.text : task.report || task.text}</p>
  </div>`)}</div>`;
}

/** 에이전트가 방금 본 그림. 무엇을 보고 판단하는지 함께 볼 수 있다 */
function Prints() {
  use('peeks');
  return html`<div class="prints">${S.peeks.slice(0, 3).reverse().map((peek) => html`<button class="print" key=${peek.id} style=${{ '--by': COLORS[peek.by] }} onClick=${() => set({ panel: `peek:${peek.id}` })} title="크게 보기">
    <img src=${`/look/${peek.id}.jpg`} alt="" /><span>${NAMES[peek.by]}: ${peek.text}</span>
  </button>`)}</div>`;
}

function Where() { // 지금 시각의 화면 조각 이름
  const ref = useRef(null);
  useEffect(() => { const show = (f) => { if (!ref.current || !S.project) return; const clip = mainOf(S.project).find((one) => f >= one.at && f < end(one)); ref.current.textContent = clip ? clip.note || S.project.media[clip.media]?.name || '검은 화면' : ''; }; show(player.f); return player.onTick(show); });
  return html`<span class="clip" ref=${ref}></span>`;
}

export function Stage() {
  use('project');
  const wide = S.project.w > S.project.h;
  return html`<main class=${`stage ${wide ? 'wide' : ''}`} aria-label="미리보기">
    <${Slips} />
    <div class="screen"><${Glass} /></div>
    <${Prints} />
  </main>`;
}

// 에이전트가 화면을 당기거나 옮기면, 툭 바뀌지 않고 움직이는 것이 보이게 한다 --------------------------

let glide = 0;
onEdit(({ op, by, before }) => {
  if (by === 'me' || op.type !== 'set' || !op.patch.cam || !before?.items[op.id]?.cam || player.playing) return;
  const from = before.items[op.id].cam;
  const to = S.project.items[op.id]?.cam;
  if (!to || (from.zoom === to.zoom && from.x === to.x && from.y === to.y)) return;
  const mine = (glide += 1);
  const t0 = performance.now();
  const step = () => {
    if (mine !== glide || !S.project.items[op.id]) { if (mine === glide) player.trial = null; return; }
    const k = Math.min(1, (performance.now() - t0) / 380);
    const e = 1 - (1 - k) ** 3;
    player.trial = k < 1 ? { [op.id]: { cam: { zoom: from.zoom + (to.zoom - from.zoom) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e } } } : null;
    paintSoon();
    if (k < 1) requestAnimationFrame(step);
  };
  step();
});

export { Where, clock, go, icon };
