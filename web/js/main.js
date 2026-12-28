// 화면을 켜고, 단축키와 끌어다 놓기를 맡는다.
import { total } from '/shared/project.js';
import { html, render, useEffect, useState } from './h.js';
import { icon } from './icons.js';
import { Panel, Toasts } from './dialogs.js';
import { Orders, busyNow } from './orders.js';
import { Pencils, ROLES } from './pencils.js';
import { go, loadFonts, player, toggle } from './player.js';
import { Shelf, bringFiles } from './shelf.js';
import { Stage } from './stage.js';
import { COLORS, NAMES, S, connect, oops, post, redo, refresh, set, undo, use } from './store.js';
import { Bench, cargo, fitAll, removePicked, splitHere, zoomTo } from './timeline.js';

const SAY = { off: '쉬는 중', idle: '쉬는 중', error: '문제가 생김' };
function Slot({ role }) {
  use('crew', 'focus');
  const worker = S.crew.find((one) => one.role === role) ?? { state: 'off', doing: '' };
  const on = ['starting', 'thinking', 'working', 'waiting'].includes(worker.state);
  return html`<button class=${`slot ${on ? 'on' : ''} ${worker.state === 'error' ? 'bad' : ''}`} data-slot=${role} aria-pressed=${S.focus === role} style=${{ '--by': COLORS[role] }} onClick=${() => set({ focus: S.focus === role ? '' : role })} title=${`${NAMES[role]}: ${worker.about ?? ''}${on && worker.job ? `\n맡은 일: ${worker.job}` : ''}\n누르면 이 에이전트만 따라 보고, 바로 시킬 수 있습니다`}>
    <i class="hole"></i><div style=${{ minWidth: 0 }}><b>${NAMES[role]}</b><span class="clip">${on ? worker.doing || '생각하는 중' : SAY[worker.state] ?? ''}</span></div>
  </button>`;
}

function Top() {
  use('project', 'follow', 'practice');
  const empty = !total(S.project);
  return html`<header class="top">
    <button class="title-of" onClick=${() => set({ panel: 'projects' })} title="프로젝트 바꾸기"><b class="clip">${S.project.name}</b>${icon('down')}</button>
    <nav class="cup" aria-label="에이전트">${ROLES.map((role) => html`<${Slot} key=${role} role=${role} />`)}</nav>
    <div class="controls">
      <button class="btn bare small" aria-pressed=${S.follow} onClick=${() => set({ follow: !S.follow })} title="에이전트가 만지는 곳을 화면이 따라갑니다">${icon('eye')} 따라 보기</button>
      <button class="btn bare icon" onClick=${() => set({ panel: 'settings' })} aria-label="설정" title="설정">${icon('gear')}</button>
      <button class="btn main" disabled=${empty} onClick=${() => set({ panel: 'finish' })}>완성본 만들기</button>
    </div>
  </header>`;
}

const KEEP = 'youtubeedit.bench';
const stored = () => { try { return Number(localStorage.getItem(KEEP)) || 0; } catch { return 0; } };
function App() {
  use('project', 'online', 'quit');
  const [high, stretch] = useState(stored() || Math.round(Math.min(330, Math.max(236, window.innerHeight * 0.32))));
  const [over, hover] = useState(false);

  useEffect(() => { // 파일을 창 어디에나 떨어뜨릴 수 있다
    const isFile = (event) => event.dataTransfer?.types?.includes('Files') && !cargo.now;
    const enter = (event) => { if (isFile(event)) { event.preventDefault(); hover(true); } };
    const leave = (event) => { if (!event.relatedTarget) hover(false); };
    const drop = (event) => { if (!isFile(event)) return; event.preventDefault(); hover(false); set({ tab: 'media' }); bringFiles([...event.dataTransfer.files]); };
    window.addEventListener('dragover', enter); window.addEventListener('dragleave', leave); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); };
  }, []);
  useEffect(() => {
    const keys = (event) => {
      if (event.isComposing) return; // 한글을 쓰는 중에 누른 글쇠는 글자의 것이다
      const typing = event.target.closest?.('input, textarea, select, [contenteditable]');
      const ctrl = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (ctrl && key === 's') { event.preventDefault(); return; } // 저장은 저절로 된다
      if (event.key === 'Escape') { if (S.panel) set({ panel: '' }); else if (S.tool === 'knife') set({ tool: 'pick' }); else if (S.select.length) set({ select: [] }); else if (busyNow()) post('/api/stop').catch(oops); if (typing) event.target.blur(); return; }
      if (typing && !(typing.type === 'range' && event.key === ' ')) return;
      if (S.panel) return;
      if (ctrl && (key === 'z' || event.code === 'KeyZ')) { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if (ctrl && (key === 'y' || event.code === 'KeyY')) { event.preventDefault(); redo(); return; }
      if (ctrl) return;
      const step = event.shiftKey ? S.project.fps : 1;
      const act = {
        Space: toggle, ArrowLeft: () => go(player.f - step), ArrowRight: () => go(player.f + step), Home: () => go(0), End: () => go(total(S.project) - 1),
        KeyS: splitHere, KeyB: () => set({ tool: S.tool === 'knife' ? 'pick' : 'knife' }), KeyV: () => set({ tool: 'pick' }), Delete: removePicked, Backspace: removePicked,
        KeyZ: () => { if (event.shiftKey) fitAll(); }, Equal: () => zoomTo(S.zoom * 1.25), Minus: () => zoomTo(S.zoom / 1.25), Slash: () => document.querySelector('#order')?.focus(),
      }[event.code];
      if (!act) return;
      if (event.code === 'Space' && event.target.closest?.('button')) event.target.blur();
      event.preventDefault();
      act();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);

  if (!S.project) return html`<div class="lost">${S.online ? '여는 중' : '프로그램과 연결하는 중'}</div>`;
  const stretchFrom = (event) => {
    const start = event.clientY;
    const was = high;
    let now = high;
    const move = (e) => { now = Math.round(Math.min(window.innerHeight * 0.62, Math.max(170, was + start - e.clientY))); stretch(now); };
    const drop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', drop); try { localStorage.setItem(KEEP, String(now)); } catch { /* 못 적어도 괜찮다 */ } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
  };
  return html`<div class=${`room ${over ? 'dropping' : ''}`}>
    <${Top} />
    <div class="upper"><${Shelf} /><${Stage} /><${Orders} /></div>
    <div class="split" onPointerDown=${stretchFrom} role="separator" aria-orientation="horizontal" aria-label="타임라인 높이"></div>
    <${Bench} high=${high} />
    <${Pencils} />
    <${Panel} />
    <${Toasts} />
    ${!S.online && html`<div class="lost"><b>${S.quit ? 'youtubeEdit를 껐습니다' : '프로그램과 연결이 끊겼습니다'}</b><span class="dim">${S.quit ? '이 창은 닫아도 됩니다.' : '저절로 다시 연결합니다. 계속 이러면 youtubeEdit를 다시 실행해 주세요.'}</span></div>`}
  </div>`;
}

render(html`<${App} />`, document.querySelector('#app'));
refresh().then(() => { connect(); loadFonts(); }).catch((error) => { set({ online: false }); oops(error); setTimeout(() => window.location.reload(), 2500); });
