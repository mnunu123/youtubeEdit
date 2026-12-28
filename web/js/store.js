// 화면이 아는 모든 것. 서버가 보낸 소식을 받아 고치고, 달라진 칸을 보고 있는 부품만 다시 그린다.
import { apply, changes } from '/shared/ops.js';
import { spoken, total } from '/shared/project.js';
import { useEffect, useState } from './h.js';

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
let waiting = null;
function shout(keys) {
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
  useEffect(() => watch(keys, () => turn((n) => n + 1)), []);
  return S;
}

// 서버와 이야기하기 ---------------------------------------------------------------

export class Trouble extends Error {
  constructor(message, hint) { super(message); this.hint = hint; }
}
export async function call(method, path, body) {
  let answer;
  try {
    answer = await fetch(path, { method, headers: { 'x-youtubeedit': '1', ...(body && !(body instanceof Blob) ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) });
  } catch {
    throw new Trouble('프로그램과 연결이 끊겼습니다.', '프로그램을 다시 켜 주세요.');
  }
  const got = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Trouble(got.error ?? '일을 마치지 못했습니다.', got.hint ?? '');
  return got;
}
export const post = (path, body = {}) => call('POST', path, body);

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

/** 사람이 직접 하는 편집. 화면에서 먼저 해 보고 서버에 보낸다. 서버가 거절하면 서버의 모습으로 돌아온다 */
let mine = 0;
export async function edit(op, { label, group } = {}) {
  if (!S.project) return null;
  let note = null;
  try {
    const before = S.project;
    const done = apply(before, op);
    note = done;
    mine += 1;
    set({ project: done.project });
    tellEdit({ op, by: 'me', before, after: done.project, local: true });
  } catch (error) { oops(error); return null; }
  try {
    await post('/api/do', { op, label, group });
  } catch (error) { oops(error); await refresh(); } finally { mine -= 1; }
  return note;
}
export const undo = () => post('/api/undo').then(({ label }) => label !== null && toast(`되돌렸습니다: ${label}`), oops);
export const redo = () => post('/api/redo').then(({ label }) => label !== null && toast(`다시 했습니다: ${label}`), oops);

const editEars = new Set();
/** 프로젝트가 바뀔 때마다 무엇이 바뀌었는지 듣는다 */
export const onEdit = (fn) => { editEars.add(fn); return () => editEars.delete(fn); };
const tellEdit = (news) => { for (const fn of editEars) fn(news); };
const actEars = new Set();
export const onAct = (fn) => { actEars.add(fn); return () => actEars.delete(fn); };

export async function refresh() {
  const got = await call('GET', '/api/state');
  const { rev, project, feed, gear, undo: u, redo: r, crew, settings, about, sounds, ear, practice } = got;
  const fresh = S.project?.id !== project.id;
  set({ rev, project, feed, gear, undo: u, redo: r, crew, settings, about, sounds, ear, practice, online: true, ...(fresh ? { select: [], media: '', ghosts: {}, flash: {}, leaving: [], peeks: [], issues: [], words: {} } : {}) });
  tellEdit({ op: { type: 'restore' }, by: 'me', before: null, after: project, fresh });
  for (const [id, one] of Object.entries(gear)) if (one.hasWords) loadWords(id);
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
  project: () => refresh(),
  op: ({ rev, op, by, act, how, undo: u, redo: r }) => {
    if (rev <= S.rev && S.rev - rev < 1000) return;
    const before = S.project;
    if (by === 'me' && op.type !== 'restore' && !how) { // 내가 화면에서 먼저 해 둔 편집이다. 그 사이 다른 손이 끼지 않았으면 그대로 둔다
      if (rev === S.rev + 1 && mine > 0) { set({ rev, undo: u, redo: r }); return; }
    }
    if (rev !== S.rev + 1 || mine > 0) { refresh(); return; }
    try {
      const { project, ids } = apply(before, op);
      if (op.type !== 'media.add' && op.type !== 'media.set') mark(before, project, by);
      const plan = S.ghosts[by];
      const placed = op.type === 'main.insert' ? op.clips.length : op.type === 'add' ? op.items.length : 0;
      if (plan?.list && placed) S.ghosts = { ...S.ghosts, [by]: { ...plan, list: plan.list.slice(placed), after: plan.after && ids?.length ? ids.at(-1) : null } }; // 점선으로 보이던 것이 진짜로 놓였다
      set({ project, rev, undo: u, redo: r, select: S.select.filter((id) => project.items[id]) });
      tellEdit({ op, by, act, before, after: project, how });
    } catch { refresh(); }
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
  let first = true;
  line.onopen = () => { if (!first) refresh().catch(() => {}); first = false; set({ online: true }); };
  line.onerror = () => set({ online: false });
  for (const [type, work] of Object.entries(HEARD)) line.addEventListener(type, (event) => work(JSON.parse(event.data)));
  const name = () => { document.title = S.project ? `${S.project.name} - youtubeEdit` : 'youtubeEdit'; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) name(); });
  watch(['project'], () => { if (!document.hidden) name(); });
  name();
}

export const COLORS = { pd: '#FF9A3D', cut: '#F4546F', words: '#F7CE46', sound: '#53A4FF', art: '#3FC98B', check: '#B897F5' };
export const NAMES = { pd: '총괄', cut: '컷', words: '자막', sound: '소리', art: '그림', check: '검수', me: '나' };
export const colorOf = (by) => COLORS[by] ?? null;
