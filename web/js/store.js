// 화면이 아는 모든 것. 서버가 보낸 소식을 받아 고치고, 달라진 칸을 보고 있는 부품만 다시 그린다.
import { apply, changes } from '/shared/ops.js';
import { spoken, total } from '/shared/project.js';
import { useLayoutEffect, useRef, useState } from './h.js';

export const S = {
  project: null, rev: 0, undo: 0, redo: 0,
  feed: [], gear: {}, crew: [], settings: {}, about: {}, sounds: [], ear: {},
  words: {}, // 받아쓰기 { m1: { words, lines } }
  select: [], media: '', // 고른 조각들, 고른 재료
  ghosts: {}, // 에이전트가 적고 있는 것 { 담당: { lane, list } }
  flash: {}, // 방금 달라진 조각 { 번호: { by, kind, t } }
  leaving: [], // 방금 지워진 조각
  peeks: [], // 에이전트가 보고 있는 그림
  issues: [], // 검수가 찾은 곳
  speaking: {}, // 말하는 중인 글 { 담당: 글 }
  films: {}, // 만드는 중인 완성본 { 번호: { step, note } }
  zoom: 2, follow: true, focus: '', tab: 'media', tool: 'pick', practice: false, linked: true, online: true, panel: '',
};

const watchers = new Map();
export function watch(keys, fn) {
  for (const key of keys) { if (!watchers.has(key)) watchers.set(key, new Set()); watchers.get(key).add(fn); }
  return () => { for (const key of keys) watchers.get(key)?.delete(fn); };
}
const beats = {}; // 칸마다 지금까지 바뀐 횟수
let waiting = null;
function shout(keys) {
  for (const key of keys) beats[key] = (beats[key] ?? 0) + 1;
  if (!waiting) { waiting = new Set(); queueMicrotask(() => { const now = waiting; waiting = null; const calls = new Set(); for (const key of now) for (const fn of watchers.get(key) ?? []) calls.add(fn); for (const fn of calls) fn(); }); }
  for (const key of keys) waiting.add(key);
}
export function set(patch) {
  const keys = Object.keys(patch).filter((key) => S[key] !== patch[key]);
  if (!keys.length) return;
  Object.assign(S, patch);
  shout(keys);
}
/** 부품이 볼 칸을 적으면, 그 칸이 바뀔 때만 다시 그린다 */
export function use(...keys) {
  const [, turn] = useState(0);
  const sum = () => keys.reduce((n, key) => n + (beats[key] ?? 0), 0);
  const drawn = useRef(0);
  drawn.current = sum();
  useLayoutEffect(() => {
    const again = () => turn((n) => n + 1);
    if (sum() !== drawn.current) again(); // 그리고 나서 듣기 시작하기 전에 이미 바뀌었다. 놓치면 옛 모습에 멈춘다
    return watch(keys, again);
  }, []);
  return S;
}

// 서버와 이야기하기 ---------------------------------------------------------------

export class Trouble extends Error {
  constructor(message, hint) { super(message); this.hint = hint; }
}
async function ask(method, path, body) {
  let answer;
  try {
    answer = await fetch(path, { method, headers: { 'x-youtubeedit': '1', ...(body && !(body instanceof Blob) ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) });
  } catch {
    throw new Trouble('프로그램과 연결이 끊겼습니다.', '프로그램을 다시 켜 주세요.');
  }
  const got = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Trouble(got.error ?? '일을 마치지 못했습니다.', got.hint ?? '');
  return { got, seq: Number(answer.headers.get('x-seq')) || 0 };
}
/** 서버에 시키고, 그 일로 바뀐 것이 화면에 들어올 때까지 기다린다 */
export async function call(method, path, body) {
  const { got, seq } = await ask(method, path, body);
  if (method !== 'GET') await arrive(seq);
  return got;
}
export const post = (path, body = {}) => call('POST', path, body);
let sending = Promise.resolve();
/** 편집은 한 순서대로 보낸다. 먼저 보낸 것이 먼저 닿는다 */
async function inOrder(path, body = {}) {
  const sent = sending.then(() => ask('POST', path, body));
  sending = sent.catch(() => {});
  const { got, seq } = await sent;
  await arrive(seq);
  return got;
}

let toastId = 0;
export const toasts = { list: [] };
/** 화면 아래에 잠깐 뜨는 알림 */
export function toast(text, { hint = '', bad = false, action = null } = {}) {
  toastId += 1;
  const id = toastId;
  toasts.list = [...toasts.list.slice(-2), { id, text, hint, bad, action }];
  shout(['toasts']);
  setTimeout(() => { toasts.list = toasts.list.filter((one) => one.id !== id); shout(['toasts']); }, bad ? 7000 : 3600);
}
export const oops = (error) => toast(error.message, { hint: error.hint ?? '', bad: true });

// 서버와 같은 모습 지키기 ------------------------------------------------------------
//
// 서버의 소식에는 1씩 커지는 번호가 있다. 번호가 이어지면 그대로 듣고, 건너뛰면 서버의 모습을 통째로 다시 받는다.
// 내가 한 편집은 화면에서 먼저 해 보고 서버에 보낸다. 그 사이 에이전트가 끼어들면, 서버의 모습 위에 내 편집을 다시 얹는다.

let heard = 0; // 여기까지의 소식은 화면에 들어 있다
let base = null; // 서버의 모습 { rev, project }
let pending = []; // 아직 서버가 받았다고 하지 않은 내 편집 { key, op, from, to }
let asking = null; // 서버의 모습을 통째로 받는 중
let late = []; // 받는 동안 먼저 도착한 소식
const waits = new Set();

function reach(seq) {
  heard = seq;
  for (const one of [...waits]) if (one.seq <= heard) { waits.delete(one); one.done(); }
}
const arrive = (seq) => (seq <= heard ? Promise.resolve() : new Promise((done) => {
  const one = { seq, done };
  waits.add(one);
  setTimeout(() => { if (waits.delete(one)) refresh().then(done, done); }, 2500);
}));

function hear(seq, type, data) {
  if (asking || !base) { late.push([seq, type, data]); return; }
  if (type === 'hello' ? seq === heard : seq <= heard) return;
  if (type === 'hello' || seq !== heard + 1) { late.push([seq, type, data]); refresh().catch(() => {}); return; }
  HEARD[type]?.(data);
  reach(seq);
}

/** 서버의 모습에, 아직 서버가 받지 않은 내 편집을 얹는다 */
function lay() {
  let { project } = base;
  for (const one of pending) {
    one.from = project;
    try { one.to = apply(project, one.op).project; } catch { one.to = project; } // 서버도 거절할 편집이다
    project = one.to;
  }
  return project;
}

const own = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`; // 이 창의 이름
let count = 0;
/** 사람이 직접 하는 편집. 서버가 거절하면 서버의 모습으로 돌아온다 */
export async function edit(op, { label, group } = {}) {
  const was = S.project;
  if (!was) return null;
  let done;
  try { done = apply(was, op); } catch (error) { oops(error); return null; }
  count += 1;
  const key = `${own}-${count}`;
  pending.push({ key, op, from: was, to: done.project });
  set({ project: done.project });
  tellEdit({ op, by: 'me', before: was, after: done.project, local: true });
  try {
    return await inOrder('/api/do', { op, label, group, key, project: was.id });
  } catch (error) {
    pending = pending.filter((one) => one.key !== key);
    const shown = S.project;
    set({ project: lay() });
    tellEdit({ op: { type: 'restore' }, by: 'me', before: shown, after: S.project });
    oops(error);
    return null;
  }
}
export const undo = () => inOrder('/api/undo').then(({ label }) => label !== null && toast(`되돌렸습니다: ${label}`), oops);
export const redo = () => inOrder('/api/redo').then(({ label }) => label !== null && toast(`다시 했습니다: ${label}`), oops);

const editEars = new Set();
/** 프로젝트가 바뀔 때마다 무엇이 바뀌었는지 듣는다 */
export const onEdit = (fn) => { editEars.add(fn); return () => editEars.delete(fn); };
const tellEdit = (news) => { for (const fn of editEars) fn(news); };
const actEars = new Set();
export const onAct = (fn) => { actEars.add(fn); return () => actEars.delete(fn); };

function take({ seq, rev, keys, project, feed, gear, undo: u, redo: r, crew, settings, about, sounds, ear, practice }) {
  const fresh = S.project?.id !== project.id;
  base = { rev, project };
  pending = fresh ? [] : pending.filter((one) => !keys.includes(one.key));
  const shown = lay();
  set({ rev, project: shown, feed, gear, undo: u, redo: r, crew, settings, about, sounds, ear: { ...S.ear, ...ear }, practice, online: true, select: fresh ? [] : S.select.filter((id) => shown.items[id]), ...(fresh ? { media: '', ghosts: {}, flash: {}, leaving: [], peeks: [], issues: [], words: {} } : {}) });
  reach(seq);
  tellEdit({ op: { type: 'restore' }, by: 'me', before: null, after: shown, fresh });
  for (const [id, one] of Object.entries(gear)) if (one.hasWords) loadWords(id);
}
/** 서버의 모습을 통째로 다시 받는다. 여러 번 불러도 한 번만 받는다 */
export function refresh() {
  asking ??= ask('GET', '/api/state').then(({ got }) => {
    take(got);
    asking = null;
    const list = late;
    late = [];
    for (const one of list) hear(...one);
  }, (error) => { asking = null; late = []; throw error; });
  return asking;
}
async function loadWords(id) {
  if (S.words[id]) return;
  const got = await fetch(`/words/${id}`).then((answer) => answer.json()).catch(() => null);
  if (got) set({ words: { ...S.words, [id]: got } });
}

export const wordList = () => Object.fromEntries(Object.entries(S.words).map(([id, got]) => [id, got.words]));
export const speechNow = () => (S.project ? spoken(S.project, wordList()) : []);
export const lengthNow = () => (S.project ? total(S.project) : 0);

/** 달라진 조각을 잠깐 표시한다 */
function mark(before, after, by) {
  if (!before) return;
  const { added, changed, removed } = changes(before, after);
  const t = performance.now();
  const flash = { ...S.flash };
  for (const id of added) flash[id] = { by, kind: 'new', t };
  for (const id of changed) { const [a, b] = [before.items[id], after.items[id]]; if (a.at !== b.at && Object.keys(b).every((key) => key === 'at' || key === 'by' || a[key] === b[key])) continue; flash[id] = { by, kind: 'touch', t }; }
  const leaving = [...S.leaving, ...removed.map((id) => ({ ...before.items[id], gone: `${id}-${Math.round(t)}`, who: by }))];
  set({ flash, leaving });
  setTimeout(() => {
    const now = { ...S.flash };
    for (const id of [...added, ...changed]) if (now[id]?.t === t) delete now[id];
    set({ flash: now });
  }, 1500);
  if (removed.length) setTimeout(() => set({ leaving: S.leaving.filter((one) => !leaving.includes(one) || !removed.includes(one.id)) }), 420);
}

const HEARD = {
  project: () => { refresh().catch(() => {}); },
  op: ({ rev, op, by, act, how, key, undo: u, redo: r }) => {
    if (rev <= base.rev) return;
    if (rev !== base.rev + 1) { refresh().catch(() => {}); return; }
    const mine = key ? pending.findIndex((one) => one.key === key) : -1;
    if (mine === 0 && pending[0].from === base.project) { // 내가 먼저 해 둔 편집이고, 그 사이 다른 손이 끼지 않았다. 화면은 이미 이 모습이다
      base = { rev, project: pending.shift().to };
      set({ rev, undo: u, redo: r });
      return;
    }
    let got;
    try { got = apply(base.project, op); } catch { refresh().catch(() => {}); return; }
    base = { rev, project: got.project };
    if (mine >= 0) pending.splice(mine, 1);
    const was = S.project;
    const project = lay();
    if (mine < 0 && op.type !== 'media.add' && op.type !== 'media.set') mark(was, project, by);
    const plan = S.ghosts[by];
    const placed = op.type === 'main.insert' ? op.clips.length : op.type === 'add' ? op.items.length : 0;
    if (plan?.list && placed) S.ghosts = { ...S.ghosts, [by]: { ...plan, list: plan.list.slice(placed), after: plan.after && got.ids?.length ? got.ids.at(-1) : null } }; // 점선으로 보이던 것이 진짜로 놓였다
    set({ project, rev, undo: u, redo: r, select: S.select.filter((id) => project.items[id]) });
    tellEdit({ op, by, act, before: was, after: project, how });
  },
  feed: (entry) => {
    const spot = S.feed.findIndex((one) => one.id === entry.id);
    const feed = spot < 0 ? [...S.feed.slice(-700), entry] : S.feed.map((one, i) => (i === spot ? entry : one));
    const speaking = entry.kind === 'say' ? { ...S.speaking, [entry.by]: '' } : S.speaking;
    set({ feed, speaking });
  },
  gear: ({ id, ...news }) => { set({ gear: { ...S.gear, [id]: { ...S.gear[id], ...news } } }); if (news.hasWords) { const words = { ...S.words }; delete words[id]; S.words = words; loadWords(id); } },
  crew: (one) => set({ crew: S.crew.map((worker) => (worker.role === one.role ? { ...worker, ...one } : worker)) }),
  act: (act) => { set({ crew: S.crew.map((worker) => (worker.role === act.by ? { ...worker, doing: act.text } : worker)) }); for (const fn of actEars) fn(act); },
  ghost: ({ by, ...rest }) => set({ ghosts: { ...S.ghosts, [by]: rest.list?.length ? rest : null } }),
  speak: ({ by, text, done }) => set({ speaking: { ...S.speaking, [by]: done ? '' : text } }),
  peek: (one) => set({ peeks: [{ ...one, t: Date.now() }, ...S.peeks].slice(0, 12) }),
  issues: ({ list, by }) => { set({ issues: list.map((one) => ({ ...one, by })) }); clearTimeout(S.issueTimer); S.issueTimer = setTimeout(() => set({ issues: [] }), 14000); },
  film: ({ id, done, ...news }) => { const films = { ...S.films }; if (done) delete films[id]; else films[id] = news; set({ films }); },
  engine: (about) => set({ about }),
  ear: (news) => { set({ ear: { ...S.ear, ...news, ready: news.done ? true : S.ear.ready } }); if (news.error) toast('받아쓰기 모델을 받지 못했습니다.', { hint: news.error, bad: true }); },
  sounds: ({ list }) => set({ sounds: list }),
  practice: ({ running }) => set({ practice: running }),
  call: ({ text }) => { if (document.hidden) document.title = `물어볼 것이 있습니다: ${text}`; },
};

export function connect() {
  const line = new EventSource('/api/events');
  line.onopen = () => set({ online: true });
  line.onerror = () => set({ online: false });
  for (const type of ['hello', ...Object.keys(HEARD)]) line.addEventListener(type, (event) => hear(Number(event.lastEventId), type, JSON.parse(event.data)));
  const name = () => { document.title = S.project ? `${S.project.name} - youtubeEdit` : 'youtubeEdit'; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) name(); });
  watch(['project'], () => { if (!document.hidden) name(); });
  name();
}

export const COLORS = { pd: '#FF9A3D', cut: '#F4546F', words: '#F7CE46', sound: '#53A4FF', art: '#3FC98B', check: '#B897F5' };
export const NAMES = { pd: '총괄', cut: '컷', words: '자막', sound: '소리', art: '그림', check: '검수', me: '나' };
export const colorOf = (by) => COLORS[by] ?? null;
