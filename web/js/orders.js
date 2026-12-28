// 작업 지시. 말로 시키고, 누가 무엇을 했는지 읽고, 도중에 끼어든다.
import { clock, minutes } from '/shared/project.js';
import { html, useEffect, useLayoutEffect, useRef, useState } from './h.js';
import { icon } from './icons.js';
import { watchFor } from './pencils.js';
import { go, player } from './player.js';
import { COLORS, NAMES, S, colorOf, oops, post, set, toast, use } from './store.js';

const BUSY = ['starting', 'thinking', 'working', 'waiting'];
const busyNow = () => S.practice || S.crew.some((worker) => BUSY.includes(worker.state));

// 기록 --------------------------------------------------------------------------

const jump = (entry) => { const ids = (entry.ids ?? []).filter((id) => S.project.items[id]); const at = ids.length ? S.project.items[ids[0]].at + Math.min(6, S.project.items[ids[0]].len / 2) : entry.at; if (at !== null && at !== undefined) go(at); set({ select: ids }); };
const back = (group) => post('/api/back', { group }).then(({ label }) => toast(`"${label}" 전으로 돌아갔습니다`, { hint: '되돌리기(Ctrl+Z)를 누르면 다시 돌아옵니다.' }), oops);

function Did({ entry }) {
  return html`<div class="did" style=${{ '--by': COLORS[entry.by] }}>
    <button class="go" onClick=${() => jump(entry)} title="그 자리 보기">${entry.text}</button>
    ${entry.group && html`<button class="link back" onClick=${() => back(entry.group)} title="이 일과 그 뒤의 편집을 모두 되돌립니다">여기 전으로</button>`}
  </div>`;
}
function Many({ list }) {
  const [open, turn] = useState(false);
  const hidden = open || list.length <= 6 ? 0 : list.length - 4;
  return html`<div class="many">${hidden > 0 && html`<button class="link" style=${{ textAlign: 'left', fontSize: '12px' }} onClick=${() => turn(true)}>앞의 ${hidden}개 더 보기</button>`}${list.slice(hidden).map((entry) => html`<${Did} key=${entry.id} entry=${entry} />`)}</div>`;
}
function Task({ entry }) {
  const [open, turn] = useState(false);
  const worker = S.crew.find((one) => one.role === entry.to);
  return html`<div class="give" style=${{ '--by': COLORS[entry.to] }}>
    <b>${NAMES[entry.to]}에게 맡긴 일<em>${entry.state === 'doing' ? worker?.doing || '시작하는 중' : entry.state === 'done' ? '끝남' : '멈춤'}</em></b>
    <p class=${open ? '' : 'short'} onClick=${() => turn(!open)}>${entry.text}</p>
    ${entry.report && html`<p class="report">${entry.report}</p>`}
  </div>`;
}
function Ask({ entry }) {
  const answer = (text) => post('/api/answer', { id: entry.id, text }).catch(oops);
  return html`<div class="asked" style=${{ '--by': COLORS[entry.by] }}><b>${entry.text}</b>
    ${entry.state === 'open' ? html`<div class="choices">${entry.options.map((option) => html`<button class="btn" key=${option} onClick=${() => answer(option)}>${option}</button>`)}<span class="faint">아래 칸에 적어서 답해도 됩니다.</span></div>` : entry.answer && html`<span class="dim">답: ${entry.answer}</span>`}
  </div>`;
}
function Made({ entry }) {
  use('films');
  const now = S.films[entry.id];
  const show = (open) => post('/api/show', { id: entry.id, open }).catch(oops);
  if (entry.state === 'doing') return html`<div class="filmed"><b>완성본을 만드는 중</b><div class="meter"><i style=${{ width: `${(now?.step ?? entry.step ?? 0) * 100}%` }}></i></div><div style=${{ display: 'flex', justifyContent: 'space-between' }}><span class="dim">${now?.note ?? ''}</span><button class="link" onClick=${() => post('/api/film/stop').catch(oops)}>그만두기</button></div></div>`;
  if (entry.state === 'failed') return html`<div class="noted bad">${entry.text}<small>${entry.hint}</small></div>`;
  return html`<div class="filmed"><b>완성본이 나왔습니다</b><span class="dim num">${entry.file}, ${minutes(entry.seconds ?? 0)}</span><div style=${{ display: 'flex', gap: '6px' }}>
    <button class="btn small" onClick=${() => set({ panel: `film:${entry.id}` })}>${icon('play')} 보기</button>${S.about.win ? html`<button class="btn small" onClick=${() => show(false)}>${icon('folder')} 폴더 열기</button>` : html`<a class="btn small" href=${`/film/${entry.id}`} download=${entry.file} style=${{ textDecoration: 'none', color: 'inherit' }}>${icon('down')} 내려받기</a>`}
  </div></div>`;
}

function One({ entry }) {
  switch (entry.kind) {
    case 'me': return html`<div class="mine">${entry.chips?.length > 0 && html`<div class="chips">${entry.chips.map((chip) => html`<span class="chip" key=${chip.id}>${chip.text}</span>`)}</div>`}${entry.text}<small>${entry.example ? '시연에 쓴 말' : [entry.to && entry.to !== 'pd' ? `${NAMES[entry.to]}에게 바로` : '', { sent: entry.now ? '하던 것을 끊고 전하는 중' : '전하는 중', heard: '읽었습니다', failed: '전하지 못했습니다' }[entry.state]].filter(Boolean).join(', ')}</small></div>`;
    case 'say': return html`<div class="said" style=${{ '--by': COLORS[entry.by] }}><b>${NAMES[entry.by]}</b>${entry.text}</div>`;
    case 'task': return html`<${Task} entry=${entry} />`;
    case 'ask': return html`<${Ask} entry=${entry} />`;
    case 'film': return html`<${Made} entry=${entry} />`;
    default: return html`<div class=${`noted ${entry.level === 'bad' ? 'bad' : ''}`}>${entry.text}${entry.hint && html`<small>${entry.hint}</small>`}</div>`;
  }
}

/** 이어진 손놀림은 한 묶음으로 */
function bundles(feed) {
  const out = [];
  for (const entry of feed) {
    if (entry.kind === 'act' && out.at(-1)?.acts) out.at(-1).acts.push(entry);
    else out.push(entry.kind === 'act' ? { id: entry.id, acts: [entry] } : { id: entry.id, entry });
  }
  return out;
}

const STARTERS = ['이 영상으로 30초 쇼츠 만들어 줘', '말이 끊긴 곳과 헛말을 잘라 줘', '말에 맞춰 자막 달아 줘'];
function Welcome({ write }) {
  use('project', 'about');
  const has = Object.values(S.project.media).some((media) => !media.lib);
  return html`<div class="empty" style=${{ padding: '4px 0 10px' }}>
    <b>말로 시키면 여섯 명이 나눠서 편집합니다</b>
    <span>누가 어디를 만지는지는 색연필로 보입니다. 일하는 도중에 아무 때나 말해도 됩니다. 하던 일에 바로 끼어듭니다.</span>
    ${has && html`<div style=${{ display: 'grid', gap: '6px', justifyItems: 'start' }}>${STARTERS.map((text) => html`<button class="btn small" key=${text} onClick=${() => write(text)}>${text}</button>`)}</div>`}
    <button class="link" onClick=${() => post('/api/practice').catch(oops)}>먼저 시연 보기 (AI를 쓰지 않습니다)</button>
  </div>`;
}

function Feed({ write }) {
  use('feed', 'speaking', 'crew', 'about');
  const ref = useRef(null);
  const stuck = useRef(true);
  const talking = Object.entries(S.speaking).filter(([, text]) => text);
  useLayoutEffect(() => { const el = ref.current; if (stuck.current) el.scrollTop = el.scrollHeight; });
  useEffect(() => { const el = ref.current; const eye = new ResizeObserver(() => { if (stuck.current) el.scrollTop = el.scrollHeight; }); eye.observe(el); return () => eye.disconnect(); }, []);
  const list = bundles(S.feed);
  return html`<div class="feed" ref=${ref} onScroll=${(e) => { const el = e.currentTarget; stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }} role="log" aria-label="작업 기록">
    ${!list.length && html`<${Welcome} write=${write} />`}
    ${list.map((one) => (one.acts ? html`<${Many} key=${one.id} list=${one.acts} />` : html`<${One} key=${one.id} entry=${one.entry} />`))}
    ${talking.map(([by, text]) => html`<div class="said" key=${`now${by}`} style=${{ '--by': COLORS[by] }}><b>${NAMES[by]}</b><span class="typing">${text}</span></div>`)}
  </div>`;
}

// 알림 --------------------------------------------------------------------------

function Engine() {
  use('about', 'project');
  const { about } = S;
  const [busy, turn] = useState(false);
  if (about.found === undefined || (about.found && about.login !== 'no')) return null;
  const again = () => { turn(true); post('/api/engine').then((now) => { set({ about: now }); if (!now.found || now.login === 'no') toast('아직 준비되지 않았습니다.', { hint: now.found ? '로그인을 마친 다음 다시 눌러 주세요.' : '설치가 끝난 다음 다시 눌러 주세요.' }); }, oops).finally(() => turn(false)); };
  if (!about.found) return html`<div class="notice"><b>Claude Code를 설치하면 에이전트가 일할 수 있습니다</b><span>터미널(PowerShell)에 아래 한 줄을 붙여 넣으세요. Claude 유료 구독으로 로그인해서 씁니다.</span><code>winget install Anthropic.ClaudeCode</code><div style=${{ display: 'flex', gap: '10px', alignItems: 'center' }}><button class="btn small" onClick=${again} disabled=${busy}>설치했습니다</button><span>손으로 하는 편집은 지금도 됩니다.</span></div></div>`;
  return html`<div class="notice"><b>Claude Code에 로그인해 주세요</b><span>로그인은 Claude Code 창에서 합니다. 이 프로그램은 로그인 정보를 읽지 않습니다.</span><div style=${{ display: 'flex', gap: '10px', alignItems: 'center' }}><button class="btn small" onClick=${() => post('/api/login').then(({ opened }) => { if (!opened) toast('터미널에서 claude auth login을 실행해 주세요.'); }, oops)}>로그인 창 열기</button><button class="link" onClick=${again} disabled=${busy}>로그인했습니다</button></div></div>`;
}

/** 말이 있는 영상을 넣었는데 받아쓰기 모델이 없을 때. 이것이 있어야 말을 보고 자르고 자막을 단다 */
function Ears() {
  use('gear', 'ear', 'project');
  const needs = Object.entries(S.gear).some(([id, gear]) => gear.hearing === 'model' && S.project.media[id]);
  if (!needs || S.ear.ready) return null;
  const { step } = S.ear;
  const going = step > 0 && step < 1;
  return html`<div class="notice"><b>영상 속 말을 받아 적을 준비가 필요합니다</b><span>한 번만 239MB를 받으면, 그다음부터는 이 컴퓨터 안에서 받아 적습니다. 에이전트가 말을 읽고 자르고 자막을 맞추는 데 씁니다.</span>${going ? html`<div class="meter"><i style=${{ width: `${step * 100}%` }}></i></div>` : html`<div><button class="btn small" onClick=${() => post('/api/ear').then(() => set({ ear: { ...S.ear, step: 0.001 } }), oops)}>${icon('down')} 받기</button></div>`}</div>`;
}

// 말하는 칸 -------------------------------------------------------------------------

function chipsNow() {
  const p = S.project;
  const out = [];
  for (const id of S.select.slice(0, 5)) { const item = p.items[id]; if (item) out.push({ id, text: item.text?.replaceAll('\n', ' ').slice(0, 16) || item.note || id, off: () => set({ select: S.select.filter((one) => one !== id) }) }); }
  if (S.select.length > 5) out.push({ id: 'more', text: `외 ${S.select.length - 5}개`, off: () => set({ select: S.select.slice(0, 5) }) });
  if (S.picked) out.push({ id: 'picked', text: `대본 ${minutes(S.picked.from)}~${minutes(S.picked.to)}`, off: () => set({ picked: null }) });
  else if (S.media && p.media[S.media]) out.push({ id: 'media', text: p.media[S.media].name, off: () => set({ media: '' }) });
  return out;
}

function Playhead() { // 지금 보고 있는 시각도 함께 전해진다
  const ref = useRef(null);
  useEffect(() => { const show = (f) => { if (ref.current && S.project) ref.current.textContent = clock(S.project, f); }; show(player.f); return player.onTick(show); });
  return html`<span class="faint num" ref=${ref} title="지금 보고 있는 시각도 함께 전해집니다" style=${{ fontSize: '12px' }}></span>`;
}

export function Orders() {
  use('select', 'media', 'picked', 'project', 'crew', 'focus', 'practice', 'about');
  const box = useRef(null);
  const [text, write] = useState('');
  const busy = busyNow();
  const chips = chipsNow();
  useLayoutEffect(() => { const el = box.current; el.style.height = 'auto'; el.style.height = `${Math.min(190, el.scrollHeight)}px`; }, [text]);
  const send = async (now) => {
    const line = text.trim();
    if (!line) return;
    const context = { ids: S.select, at: Math.round(player.f), ...(S.picked ? { media: S.picked.id, from: S.picked.from, to: S.picked.to } : S.media ? { media: S.media } : {}) };
    write('');
    set({ picked: null });
    watchFor(S.focus || 'pd');
    try { await post('/api/say', { text: line, to: S.focus || 'pd', now, context }); } catch (error) { write(line); oops(error); }
  };
  const keys = (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(event.ctrlKey || event.metaKey); } };
  const start = (line) => { write(line); requestAnimationFrame(() => box.current.focus()); };
  return html`<aside class="orders" aria-label="작업 지시">
    <${Engine} />
    <${Ears} />
    <${Feed} write=${start} />
    <div class="write">
      ${chips.length > 0 && html`<div class="chips">${chips.map((chip) => html`<span class="chip" key=${chip.id}><span class="clip">${chip.text}</span><button onClick=${chip.off} aria-label=${`${chip.text} 빼기`}>${icon('close')}</button></span>`)}</div>`}
      <div class="box">
        <textarea id="order" ref=${box} rows="2" value=${text} onInput=${(e) => write(e.target.value)} onKeyDown=${keys} placeholder=${busy ? '일하는 중에도 말하면 바로 따릅니다. 예: 첫 자막 더 크게' : '무엇을 편집할까요?'} aria-label="작업 지시"></textarea>
        <div class="foot">
          <select value=${S.focus || 'pd'} onChange=${(e) => set({ focus: e.target.value === 'pd' ? '' : e.target.value })} aria-label="누구에게" title="누구에게 시킬지">${Object.keys(COLORS).map((role) => html`<option value=${role}>${NAMES[role]}에게</option>`)}</select>
          <${Playhead} />
          <span class="grow"></span>
          ${busy && html`<button class="btn small" onClick=${() => post('/api/stop', S.focus ? { role: S.focus } : {}).catch(oops)} title="지금 하는 일을 모두 멈춥니다 (Esc)">${icon('stop')} 멈춤</button>`}
          ${busy && text.trim() && html`<button class="btn small" onClick=${() => send(true)} title="지금 하던 동작을 끊고 이것부터 하게 합니다 (Ctrl+Enter)">${icon('bolt')} 바로</button>`}
          <button class="btn small main" onClick=${() => send(false)} disabled=${!text.trim()} title="엔터">${icon('send')} 보내기</button>
        </div>
      </div>
    </div>
  </aside>`;
}
export { busyNow, colorOf };
