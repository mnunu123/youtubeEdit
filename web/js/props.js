// 속성. 고른 조각을 숫자와 글로 고친다. 아무것도 고르지 않았으면 영상 전체의 모양을 고친다.
import { FONTS, FRAMES, LANES, end, isSound } from '/shared/project.js';
import { html, useEffect, useRef, useState } from './h.js';
import { icon } from './icons.js';
import { paintSoon, player } from './player.js';
import { S, edit, set, use } from './store.js';
import { removePicked, splitHere } from './timeline.js';

/** 끄는 동안에는 화면에만 보여 주고, 놓았을 때 한 번 고친다 */
function Slide({ value, min, max, step, show = (v) => v, onTry, onDone }) {
  const [now, turn] = useState(value);
  const held = useRef(false);
  useEffect(() => { if (!held.current) turn(value); }, [value]);
  return html`<div class="pair"><input type="range" min=${min} max=${max} step=${step} value=${now} onInput=${(e) => { held.current = true; const v = Number(e.target.value); turn(v); onTry?.(v); }} onChange=${(e) => { held.current = false; onDone(Number(e.target.value)); }} /><output>${show(now)}</output></div>`;
}
/** 적는 동안에는 두고, 칸을 벗어나거나 엔터를 누르면 고친다 */
function Text({ value, onDone, area = false, id, rows = 2, ...rest }) {
  const [now, turn] = useState(value);
  useEffect(() => { turn(value); }, [value]);
  const done = () => { if (now !== value) onDone(now); };
  const keys = (e) => { e.stopPropagation(); if (e.key === 'Enter' && (!area || e.ctrlKey)) { e.preventDefault(); e.target.blur(); } if (e.key === 'Escape') { turn(value); requestAnimationFrame(() => e.target.blur()); } };
  return area ? html`<textarea class="field" id=${id} rows=${rows} value=${now} onInput=${(e) => turn(e.target.value)} onBlur=${done} onKeyDown=${keys} ...${rest}></textarea>` : html`<input class="field" id=${id} value=${now} onInput=${(e) => turn(e.target.value)} onBlur=${done} onKeyDown=${keys} ...${rest} />`;
}
const Row = ({ name, children }) => html`<label class="row"><span>${name}</span>${children}</label>`;
const Seg = ({ value, list, onPick, label }) => html`<div class="seg" role="group" aria-label=${label}>${list.map(([id, name]) => html`<button key=${id} aria-pressed=${value === id} onClick=${() => onPick(id)}>${name}</button>`)}</div>`;
const Color = ({ value, onDone, label }) => html`<input type="color" value=${value || '#FFFFFF'} aria-label=${label} onChange=${(e) => onDone(e.target.value.toUpperCase())} />`;
const db = (v) => `${v > 0 ? '+' : ''}${v}dB`;
const ANIMS = [['', '바로'], ['fade', '서서히'], ['pop', '튀어나옴'], ['rise', '올라옴'], ['type', '타자'], ['wipe', '닦듯이']];

function Clip({ item }) {
  const patch = (value) => edit({ type: 'set', id: item.id, patch: value });
  const p = S.project;
  const media = p.media[item.media];
  const trial = (cam) => { player.trial = { [item.id]: { cam: { ...item.cam, ...cam } } }; paintSoon(); };
  const land = (cam) => { player.trial = null; patch({ cam: { ...item.cam, ...cam } }); };
  return html`
    ${media && html`<${Row} name="당기기"><${Slide} value=${item.cam.zoom} min="1" max="4" step="0.02" show=${(v) => `${v.toFixed(2)}배`} onTry=${(v) => trial({ zoom: v })} onDone=${(v) => land({ zoom: v })} /></${Row}>
    <${Row} name="좌우"><${Slide} value=${item.cam.x} min="0" max="1" step="0.01" show=${(v) => v.toFixed(2)} onTry=${(v) => trial({ x: v })} onDone=${(v) => land({ x: v })} /></${Row}>
    <${Row} name="위아래"><${Slide} value=${item.cam.y} min="0" max="1" step="0.01" show=${(v) => v.toFixed(2)} onTry=${(v) => trial({ y: v })} onDone=${(v) => land({ y: v })} /></${Row}>
    <${Row} name="맞춤"><${Seg} label="맞춤" value=${item.fit} list=${[['cover', '채우기'], ['contain', '다 보이기'], ['blur', '흐린 바탕']]} onPick=${(v) => patch({ fit: v })} /></${Row}>
    <label class="check"><input type="checkbox" checked=${Boolean(item.camTo)} onChange=${(e) => patch({ camTo: e.target.checked ? { zoom: Math.min(8, item.cam.zoom * 1.14), x: item.cam.x, y: item.cam.y } : null })} /> 천천히 당기기</label>`}
    <${Row} name="빠르기"><${Slide} value=${item.speed} min="0.25" max="4" step="0.05" show=${(v) => `${v.toFixed(2)}배`} onDone=${(v) => patch({ speed: v })} /></${Row}>
    ${media?.hasAudio && html`<${Row} name="소리"><${Slide} value=${item.volume} min="-30" max="12" step="1" show=${db} onDone=${(v) => patch({ volume: v })} /></${Row}>
    <label class="check"><input type="checkbox" checked=${item.mute} onChange=${(e) => patch({ mute: e.target.checked })} /> 이 조각의 소리 끄기</label>`}
    <${Row} name="들어올 때"><${Seg} label="들어올 때" value=${item.enter} list=${[['', '바로'], ['dissolve', '겹쳐서'], ['flash', '번쩍'], ['black', '어둡게']]} onPick=${(v) => patch({ enter: v })} /></${Row}>
    <${Row} name="효과"><${Seg} label="효과" value=${item.fx} list=${[['', '없음'], ['punch', '툭 당기기'], ['shake', '흔들기']]} onPick=${(v) => patch({ fx: v })} /></${Row}>`;
}

function Caption({ item }) {
  const p = S.project;
  const patch = (value) => edit({ type: 'set', id: item.id, patch: value });
  const style = p.styles[item.kind];
  return html`<${Text} area id="words-of" rows="3" value=${item.text} onDone=${(v) => patch({ text: v })} aria-label="자막 글" />
    <${Row} name="종류"><${Seg} label="종류" value=${item.kind} list=${[['talk', '말'], ['tell', '해설']]} onPick=${(v) => patch({ kind: v })} /></${Row}>
    <${Row} name="말하는 이"><${Text} value=${item.who} onDone=${(v) => patch({ who: v })} placeholder="비워 두면 기본 색" /></${Row}>
    <${Row} name="크기"><${Slide} value=${item.size ?? style.size} min="30" max="180" step="2" onTry=${(v) => { player.trial = { [item.id]: { size: v } }; paintSoon(); }} onDone=${(v) => { player.trial = null; patch({ size: v }); }} /></${Row}>
    <${Row} name="색"><div class="pair"><${Color} label="자막 색" value=${item.color || p.people.find((one) => one.name === item.who)?.color || style.color} onDone=${(v) => patch({ color: v })} />${item.color && html`<button class="link" onClick=${() => patch({ color: '' })}>기본 색으로</button>`}</div></${Row}>
    <${Row} name="나타날 때"><select class="field" value=${item.anim} onChange=${(e) => patch({ anim: e.target.value })}>${ANIMS.map(([id, name]) => html`<option value=${id}>${name}</option>`)}</select></${Row}>
    ${item.pos && html`<button class="btn small" onClick=${() => patch({ pos: null })}>자리를 원래대로</button>`}`;
}

function Title({ item }) {
  const patch = (value) => edit({ type: 'set', id: item.id, patch: value });
  const base = S.project.styles.title.lines;
  const line = (i, value) => patch({ lines: [0, 1].map((k) => ({ ...(item.lines[k] ?? { text: '' }), ...(k === i ? value : {}) })).filter((one, k) => one.text || k === 0) });
  return html`${[0, 1].map((i) => html`<div class="pair" key=${i} style=${{ display: 'flex', gap: '6px' }}><${Text} id=${i ? undefined : 'words-of'} value=${item.lines[i]?.text ?? ''} onDone=${(v) => line(i, { text: v })} placeholder=${i ? '둘째 줄' : '첫째 줄'} /><${Color} label="줄 색" value=${item.lines[i]?.color ?? base[Math.min(i, base.length - 1)].color} onDone=${(v) => line(i, { color: v })} /></div>`)}
    <label class="check"><input type="checkbox" checked=${item.full} onChange=${(e) => patch({ full: e.target.checked })} /> 처음부터 끝까지 보이기</label>
    <${Row} name="나타날 때"><select class="field" value=${item.anim} onChange=${(e) => patch({ anim: e.target.value })}>${ANIMS.map(([id, name]) => html`<option value=${id}>${name}</option>`)}</select></${Row}>`;
}

function Drawn({ item }) {
  const patch = (value) => edit({ type: 'set', id: item.id, patch: value });
  return html`${['text', 'screen'].includes(item.kind) && html`<${Text} area id="words-of" value=${item.text} onDone=${(v) => patch({ text: v })} aria-label="글" /><${Row} name="크기"><${Slide} value=${item.size ?? S.project.styles.tell.size} min="24" max="260" step="2" onDone=${(v) => patch({ size: v })} /></${Row}>`}
    ${!['dim', 'mosaic', 'image'].includes(item.kind) && html`<${Row} name="색"><${Color} label="색" value=${item.color} onDone=${(v) => patch({ color: v })} /></${Row}>`}
    ${['box', 'circle', 'arrow', 'line'].includes(item.kind) && html`<${Row} name="굵기"><${Slide} value=${item.width} min="2" max="40" step="1" onDone=${(v) => patch({ width: v })} /></${Row}>`}
    ${['box', 'circle'].includes(item.kind) && html`<${Row} name="바깥 어둡게"><${Slide} value=${item.dim} min="0" max="0.9" step="0.05" show=${(v) => `${Math.round(v * 100)}%`} onDone=${(v) => patch({ dim: v })} /></${Row}>`}
    <${Row} name="진하기"><${Slide} value=${item.alpha} min="0.1" max="1" step="0.05" show=${(v) => `${Math.round(v * 100)}%`} onDone=${(v) => patch({ alpha: v })} /></${Row}>`;
}

function Sounded({ item }) {
  const patch = (value) => edit({ type: 'set', id: item.id, patch: value });
  const { fps } = S.project;
  return html`<${Row} name="크기"><${Slide} value=${item.volume} min="-40" max="12" step="1" show=${db} onDone=${(v) => patch({ volume: v })} /></${Row}>
    <${Row} name="서서히 커짐"><${Slide} value=${item.fadeIn / fps} min="0" max="5" step="0.1" show=${(v) => `${v.toFixed(1)}초`} onDone=${(v) => patch({ fadeIn: v * fps })} /></${Row}>
    <${Row} name="서서히 작아짐"><${Slide} value=${item.fadeOut / fps} min="0" max="5" step="0.1" show=${(v) => `${v.toFixed(1)}초`} onDone=${(v) => patch({ fadeOut: v * fps })} /></${Row}>
    ${item.lane === 'music' && html`<label class="check"><input type="checkbox" checked=${item.duck !== false} onChange=${(e) => patch({ duck: e.target.checked })} /> 말하는 동안 줄이기</label>`}`;
}

function Picked({ item }) {
  const p = S.project;
  const media = p.media[item.media];
  const Body = isSound(item.lane) ? Sounded : { main: Clip, over: Clip, caption: Caption, title: Title, graphic: Drawn }[item.lane];
  return html`<div class="props">
    <div><h3>${LANES[item.lane].name}</h3><div class="faint num">${(item.at / p.fps).toFixed(2)}초부터 ${(item.len / p.fps).toFixed(2)}초 동안</div>${media && html`<div class="faint clip">${media.name}</div>`}</div>
    <${Body} item=${item} key=${item.id} />
    <div class="pair" style=${{ display: 'flex', gap: '6px' }}><button class="btn small" onClick=${splitHere} disabled=${item.full || player.f <= item.at || player.f >= end(item)}>${icon('knife')} 나누기</button><button class="btn small" onClick=${removePicked}>${icon('trash')} 지우기</button></div>
  </div>`;
}

function Style({ target, name }) {
  const style = S.project.styles[target];
  const patch = (value) => edit({ type: 'style', target, patch: value });
  const line = target === 'title';
  return html`<div class="fold"><h3>${name}</h3>
    <${Row} name="글꼴"><select class="field" value=${`${style.font}|${style.weight}`} onChange=${(e) => { const [font, weight] = e.target.value.split('|'); patch({ font, weight: Number(weight) }); }}>${FONTS.flatMap((font) => Object.keys(font.weights).map((weight) => html`<option value=${`${font.family}|${weight}`}>${font.name}${Object.keys(font.weights).length > 1 ? ` ${{ 700: '굵게', 800: '더 굵게', 900: '가장 굵게' }[weight]}` : ''}</option>`))}</select></${Row}>
    ${!line && html`<${Row} name="크기"><${Slide} value=${style.size} min="30" max="160" step="2" onDone=${(v) => patch({ size: v })} /></${Row}>
    <${Row} name="높이"><${Slide} value=${style.y} min="60" max=${S.project.h - 60} step="5" onDone=${(v) => patch({ y: v })} /></${Row}>
    <${Row} name="색"><div class="pair"><${Color} label=${`${name} 색`} value=${style.color} onDone=${(v) => patch({ color: v })} /><label class="check"><input type="checkbox" checked=${Boolean(style.box)} onChange=${(e) => patch({ box: e.target.checked ? {} : null })} /> 상자</label><label class="check"><input type="checkbox" checked=${Boolean(style.stroke)} onChange=${(e) => patch({ stroke: e.target.checked ? {} : null })} /> 테두리</label></div></${Row}>`}
  </div>`;
}

function Whole() {
  const p = S.project;
  const patch = (value) => edit({ type: 'project', patch: value });
  return html`<div class="props">
    <h3>영상 전체</h3>
    <${Row} name="화면 틀"><select class="field" value=${p.frame} onChange=${(e) => edit({ type: 'frame', frame: e.target.value })}>${Object.entries(FRAMES).map(([id, frame]) => html`<option value=${id}>${frame.name}</option>`)}</select></${Row}>
    <${Row} name="바탕색"><${Color} label="바탕색" value=${p.bg} onDone=${(v) => patch({ bg: v })} /></${Row}>
    <${Row} name="소리 크기"><${Slide} value=${p.loud} min="-20" max="-8" step="1" show=${(v) => `${v}`} onDone=${(v) => patch({ loud: v })} /></${Row}>
    <${Row} name="말할 때 음악"><${Slide} value=${p.duck} min="0" max="24" step="1" show=${(v) => (v ? `-${v}dB` : '그대로')} onDone=${(v) => patch({ duck: v })} /></${Row}>
    ${p.people.length > 0 && html`<div class="fold"><h3>사람마다 자막 색</h3>${p.people.map((person, i) => html`<${Row} name=${person.name} key=${person.name}><${Color} label=${`${person.name} 색`} value=${person.color} onDone=${(v) => patch({ people: p.people.map((one, k) => (k === i ? { ...one, color: v } : one)) })} /></${Row}>`)}</div>`}
    <${Style} target="talk" name="말 자막" /><${Style} target="tell" name="해설 자막" /><${Style} target="title" name="제목" />
  </div>`;
}

export function Props() {
  use('select', 'project');
  const items = S.select.map((id) => S.project.items[id]).filter(Boolean);
  return html`<div class="drawer">${items.length === 1 ? html`<${Picked} item=${items[0]} />` : items.length > 1 ? html`<div class="props"><h3>${items.length}개를 골랐습니다</h3><button class="btn small" onClick=${removePicked}>${icon('trash')} 모두 지우기</button><button class="link" onClick=${() => set({ select: [] })}>고르기 풀기</button></div>` : html`<${Whole} />`}</div>`;
}
