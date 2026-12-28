// 가운데에 뜨는 창: 프로젝트, 설정, 완성본, 크게 보기.
import { FRAMES, minutes } from '/shared/project.js';
import { html, useEffect, useRef, useState } from './h.js';
import { icon } from './icons.js';
import { player } from './player.js';
import { NAMES, S, call, edit, oops, post, refresh, set, toast, toasts, use } from './store.js';

const shut = () => set({ panel: '' });
function Sheet({ title, big = false, children }) {
  const ref = useRef(null);
  useEffect(() => { const was = document.activeElement; ref.current.focus(); return () => was?.focus?.(); }, []);
  return html`<div class="veil" onPointerDown=${(e) => { if (e.target === e.currentTarget) shut(); }}>
    <section class=${`sheet ${big ? 'big' : ''}`} role="dialog" aria-modal="true" aria-label=${title} tabindex="-1" ref=${ref} onKeyDown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } }}>
      <header><h2>${title}</h2><button class="btn bare icon" onClick=${shut} aria-label="닫기">${icon('close')}</button></header>${children}
    </section>
  </div>`;
}

/** 화면 틀의 작은 그림 */
function Shape({ frame, tall = 92 }) {
  const { w, h, win, styles } = FRAMES[frame];
  const k = h > w ? tall / h : (tall * 0.92) / w;
  const size = (v) => `${Math.round(v * k)}px`;
  return html`<i style=${{ width: size(w), height: size(h) }}><u style=${{ left: size(win.x), top: size(win.y), width: size(win.w), height: size(win.h), borderRadius: size(win.r) }}></u>${styles.title.lines.map((line) => html`<s style=${{ top: `${((line.y - 26) / h) * 100}%`, background: line.color }}></s>`)}<s style=${{ top: `${((styles.talk.y - 26) / h) * 100}%`, left: '28%', right: '28%' }}></s></i>`;
}

function Projects() {
  const [list, fill] = useState(null);
  const [name, call_] = useState('');
  const [frame, shape] = useState('story');
  const [busy, turn] = useState(false);
  const load = () => call('GET', '/api/projects').then((got) => fill(got.list), oops);
  useEffect(() => { load(); }, []);
  const work = async (job) => { if (S.crew.some((worker) => ['starting', 'thinking', 'working', 'waiting'].includes(worker.state)) && !window.confirm('에이전트가 일하는 중입니다. 다른 프로젝트를 열면 하던 일을 멈춥니다. 열까요?')) return; turn(true); try { await job(); await refresh(); shut(); } catch (error) { oops(error); } turn(false); };
  const drop = async (event, one) => { event.stopPropagation(); if (!window.confirm(`"${one.name}" 프로젝트를 지울까요? 원본 영상은 지워지지 않습니다. 지운 프로젝트는 되살릴 수 없습니다.`)) return; await call('DELETE', `/api/projects/${one.id}`).catch(oops); load(); };
  return html`<${Sheet} title="프로젝트">
    <div class="fields">
      <div class="frames">${Object.entries(FRAMES).map(([id, one]) => html`<button class="frame" key=${id} aria-pressed=${frame === id} onClick=${() => shape(id)}><${Shape} frame=${id} /><span>${one.name}</span></button>`)}</div>
      <div style=${{ display: 'flex', gap: '8px' }}><input class="field" value=${name} placeholder="새 영상 이름" onInput=${(e) => call_(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing) work(() => post('/api/projects', { name, frame })); }} aria-label="새 영상 이름" /><button class="btn main" disabled=${busy} onClick=${() => work(() => post('/api/projects', { name, frame }))}>새로 만들기</button></div>
    </div>
    <div class="works">${(list ?? []).map((one) => html`<div class="work" role="button" tabindex="0" key=${one.id} onClick=${() => (one.id === S.project.id ? shut() : work(() => post(`/api/projects/${one.id}/open`)))} onKeyDown=${(e) => { if (e.key === 'Enter') e.currentTarget.click(); }}>
      <span class="pic" style=${one.cover ? { background: `#181B1A url(/cover/${one.id}.jpg?${one.changed}) center / cover no-repeat` } : {}}></span>
      <span class="in"><b class="clip">${one.name}</b><small class="num">${one.id === S.project.id ? '지금 열려 있음' : one.seconds ? `${minutes(one.seconds)}, ${new Date(one.changed).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}` : '비어 있음'}</small></span>
      ${one.id !== S.project.id && html`<button class="btn small icon off" onClick=${(e) => drop(e, one)} aria-label=${`${one.name} 지우기`}>${icon('trash')}</button>`}
    </div>`)}</div>
    <button class="link" style=${{ justifySelf: 'start' }} onClick=${() => work(async () => { await post('/api/projects/sample'); })}>연습용 영상으로 열기</button>
  </${Sheet}>`;
}

const EFFORTS = [['low', '적게'], ['medium', '보통'], ['high', '깊게'], ['xhigh', '더 깊게'], ['max', '가장 깊게']];
const PACES = [['slow', '천천히'], ['normal', '보통'], ['fast', '빠르게']];
function Options() {
  use('settings', 'about', 'ear');
  const { settings: v, about } = S;
  const save = (patch) => post('/api/settings', patch).then((settings) => set({ settings }), oops);
  const [guide, write] = useState(v.guide);
  const folder = (which) => post('/api/folder', { which }).then(({ path }) => { if (path) save(which === 'sfx' ? { sfxDir: path } : { outputDir: path }); }, oops);
  const used = S.crew.reduce((sum, worker) => sum + (worker.usage?.wrote ?? 0), 0);
  return html`<${Sheet} title="설정"><div class="fields">
    <div class="row"><span>Claude Code</span><div>${about.found ? `${about.version}${about.login === 'yes' ? ', 로그인됨' : about.login === 'no' ? ', 로그인 필요' : ''}` : '설치되어 있지 않음'} <button class="link" onClick=${() => post('/api/engine').then((now) => { set({ about: now }); toast('다시 확인했습니다'); }, oops)}>다시 확인</button><p class="help">에이전트는 이 컴퓨터의 Claude Code로 일하고, 내 구독의 사용량을 씁니다. 에이전트가 들여다본 장면과 받아쓴 글은 Claude에게 보내지고, 영상 파일은 보내지 않습니다.${used ? ` 켜고 나서 지금까지 에이전트가 쓴 글은 ${used.toLocaleString()}토큰입니다.` : ''}</p></div></div>
    <div class="row"><span>모델</span><div><select class="field" value=${v.model} onChange=${(e) => save({ model: e.target.value })}>${(about.models ?? []).map((model) => html`<option value=${model.id}>${model.name}</option>`)}<option value="">Claude Code에 정해 둔 것</option></select><p class="help">모델이나 생각하는 정도를 바꾸면 에이전트가 새로 시작합니다. 편집한 것은 그대로 있습니다.</p></div></div>
    <div class="row"><span>생각하는 정도</span><div class="seg">${EFFORTS.map(([id, name]) => html`<button key=${id} aria-pressed=${v.effort === id} onClick=${() => save({ effort: id })}>${name}</button>`)}</div></div>
    <div class="row"><span>손 빠르기</span><div><div class="seg">${PACES.map(([id, name]) => html`<button key=${id} aria-pressed=${v.pace === id} onClick=${() => save({ pace: id })}>${name}</button>`)}</div><p class="help">색연필이 움직이는 빠르기입니다. 천천히로 두면 하나하나 눈으로 따라갈 수 있습니다.</p></div></div>
    <div class="row"><span>내 편집 기준</span><div><textarea class="field" rows="5" value=${guide} onInput=${(e) => write(e.target.value)} onBlur=${() => { if (guide !== v.guide) save({ guide }).then(() => toast('편집 기준을 저장했습니다')); }} placeholder="예: 자막은 한 줄 12자까지. 첫 3초 안에 사람 얼굴이 나오게. 효과음은 세 번 넘게 쓰지 않기."></textarea><p class="help">모든 에이전트가 일하기 전에 읽습니다.</p></div></div>
    <div class="row"><span>완성본 폴더</span><div>${v.outputDirNow}${about.win && html` <button class="link" onClick=${() => folder('out')}>바꾸기</button>`}</div></div>
    <div class="row"><span>내 효과음 폴더</span><div>${v.sfxDir || '고르지 않음'}${about.win && html` <button class="link" onClick=${() => folder('sfx')}>고르기</button>`}${v.sfxDir && html` <button class="link" onClick=${() => save({ sfxDir: '' })}>빼기</button>`}<p class="help">폴더 안의 소리를 이름과 폴더 이름으로 찾아 씁니다.</p></div></div>
    <div class="row"><span>받아쓰기 모델</span><div>${S.ear.ready ? '받아 두었음' : S.ear.step > 0 && S.ear.step < 1 ? `받는 중 ${Math.round(S.ear.step * 100)}%` : html`<button class="btn small" onClick=${() => post('/api/ear').then(() => set({ ear: { ...S.ear, step: 0.001 } }), oops)}>받기 (239MB)</button>`}</div></div>
    <div class="row"><span>프로그램</span><div>youtubeEdit ${about.app} <button class="link" onClick=${() => post('/api/quit').then(() => { set({ online: false, quit: true }); window.close(); }, oops)}>끄기</button><p class="help">창을 모두 닫으면 하던 일이 끝난 다음 저절로 꺼집니다.</p></div></div>
  </div></${Sheet}>`;
}

function Finish() {
  use('settings');
  const [name, call_] = useState(S.project.name);
  const [quality, pick] = useState('high');
  const start = () => { if (name.trim() && name !== S.project.name) edit({ type: 'project', patch: { name: name.trim() } }); post('/api/film', { name: name.trim(), quality }).then(shut, oops); };
  return html`<${Sheet} title="완성본 만들기"><div class="fields">
    <div class="row"><span>파일 이름</span><input class="field" value=${name} onInput=${(e) => call_(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing) start(); }} /></div>
    <div class="row"><span>화질</span><div><div class="seg"><button aria-pressed=${quality === 'high'} onClick=${() => pick('high')}>올릴 것</button><button aria-pressed=${quality === 'fast'} onClick=${() => pick('fast')}>빨리 확인할 것</button></div><p class="help num">${S.project.w}x${S.project.h}, 30프레임, mp4</p></div></div>
    <div class="row"><span>저장할 곳</span><div style=${{ paddingTop: '6px' }}>${S.settings.outputDirNow}</div></div>
    <button class="btn main" style=${{ justifySelf: 'end' }} onClick=${start}>만들기</button>
  </div></${Sheet}>`;
}

function Peek({ id }) {
  const peek = S.peeks.find((one) => one.id === id);
  return html`<${Sheet} big title=${peek ? `${NAMES[peek.by]}: ${peek.text}` : '본 그림'}><img class="zoomed" src=${`/look/${id}.jpg`} alt="" /></${Sheet}>`;
}
function Watch({ id }) {
  const entry = S.feed.find((one) => one.id === id);
  useEffect(() => { if (player.playing) document.querySelector('[data-play]')?.click(); }, []);
  return html`<${Sheet} title=${entry?.file ?? '완성본'}><video class="zoomed" src=${`/film/${id}`} controls autoplay></video></${Sheet}>`;
}

export function Panel() {
  use('panel');
  const [kind, id] = S.panel.split(':');
  return { projects: html`<${Projects} />`, settings: html`<${Options} />`, finish: html`<${Finish} />`, peek: html`<${Peek} id=${id} />`, film: html`<${Watch} id=${id} />` }[kind] ?? null;
}

export function Toasts() {
  use('toasts');
  return html`<div class="toasts" role="status">${toasts.list.map((one) => html`<div class=${`toast ${one.bad ? 'bad' : ''}`} key=${one.id}>${one.text}${one.hint && html`<small>${one.hint}</small>`}</div>`)}</div>`;
}
