// 왼쪽 서랍: 재료, 대본, 소리, 속성.
import { minutes, sourceEnd } from '/shared/project.js';
import { html, useEffect, useMemo, useRef, useState } from './h.js';
import { icon } from './icons.js';
import { Props } from './props.js';
import { player } from './player.js';
import { S, call, colorOf, oops, post, set, toast, use } from './store.js';
import { cargo, place } from './timeline.js';

export async function bringFiles(files) {
  for (const file of files) {
    const id = `${file.name}${file.size}`;
    set({ incoming: { ...S.incoming, [id]: file.name } });
    try {
      const { wrong } = await call('POST', `/api/upload?name=${encodeURIComponent(file.name)}`, file);
      for (const one of wrong) toast(`${one.name}: ${one.text}`, { hint: one.hint, bad: true });
    } catch (error) { oops(error); }
    const rest = { ...S.incoming };
    delete rest[id];
    set({ incoming: rest });
  }
}
export async function pick() {
  if (S.about.win) {
    try {
      const { made, wrong } = await post('/api/pick');
      for (const one of wrong) toast(`${one.name}: ${one.text}`, { hint: one.hint, bad: true });
      if (made.length) set({ tab: 'media' });
    } catch (error) { oops(error); }
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = 'video/*,audio/*,image/*';
  input.hidden = true;
  input.onchange = () => { const files = [...input.files]; input.remove(); bringFiles(files); };
  input.oncancel = () => input.remove();
  document.body.append(input); // 화면에 붙여 두지 않으면 고르는 사이에 브라우저가 치워 버릴 수 있다
  input.click();
}

/** 재료 한 칸. 위에서 옆으로 훑으면 그 순간의 그림이 보인다 */
function Film({ media }) {
  const gear = S.gear[media.id] ?? {};
  const { strip } = gear;
  const ref = useRef(null);
  const [spot, look] = useState(0.12);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    canvas.width = w * ratio; canvas.height = h * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    if (strip) {
      const image = new Image();
      image.src = `/strip/${media.key}.jpg`;
      image.onload = () => {
        const k = Math.min(strip.count - 1, Math.max(0, Math.round((spot * media.dur) / strip.step)));
        const s = Math.max(w / strip.w, h / strip.h);
        const [cw, ch] = [w / s, h / s];
        ctx.drawImage(image, (k % strip.cols) * strip.w + (strip.w - cw) / 2, Math.floor(k / strip.cols) * strip.h + (strip.h - ch) / 2, cw, ch, 0, 0, w, h);
      };
    } else if (media.kind === 'image') {
      const image = new Image();
      image.src = `/media/${media.id}`;
      image.onload = () => { const s = Math.max(w / image.naturalWidth, h / image.naturalHeight); ctx.drawImage(image, (w - image.naturalWidth * s) / 2, (h - image.naturalHeight * s) / 2, image.naturalWidth * s, image.naturalHeight * s); };
    } else if (gear.peaks) {
      fetch(`/peaks/${media.id}`).then((answer) => answer.arrayBuffer()).then((data) => {
        const peaks = new Uint8Array(data);
        ctx.fillStyle = '#929A95';
        for (let x = 0; x < w; x += 3) { const [a, b] = [Math.floor((x / w) * peaks.length), Math.floor(((x + 3) / w) * peaks.length)]; let top = 0; for (let i = a; i < b; i += 1) top = Math.max(top, peaks[i]); const tall = Math.max(1, (top / 255) ** 1.5 * h * 0.8); ctx.fillRect(x, (h - tall) / 2, 2, tall); }
      }).catch(() => {});
    }
  }, [strip, gear.peaks, spot]);
  const used = Object.values(S.project.items).some((item) => item.media === media.id);
  const drop = async (event) => { event.stopPropagation(); const { gone } = await call('DELETE', `/api/media/${media.id}`).catch((error) => { oops(error); return {}; }); if (gone?.length) toast(`재료와 함께 타임라인에서 ${gone.length}조각이 빠졌습니다.`); };
  const hearing = gear.hearing > 0 && gear.hearing < 1;
  const step = hearing ? gear.hearing : gear.step > 0 && gear.step < 1 ? gear.step : null;
  const doing = gear.note || (media.kind === 'video' && !strip ? '훑어보는 중' : hearing ? '말을 받아 적는 중' : step !== null ? '미리보기를 준비하는 중' : '');
  return html`<div class="film" role="button" tabindex="0" data-media=${media.id} aria-pressed=${S.media === media.id} draggable="true"
    onClick=${() => set({ media: S.media === media.id ? '' : media.id, select: [] })} onDblClick=${() => place({ media: media.id }, 'main', null)}
    onKeyDown=${(e) => { if (e.key === 'Enter') place({ media: media.id }, 'main', null); }}
    onDragStart=${(e) => { cargo.now = { media: media.id }; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', media.name); }} onDragEnd=${() => { cargo.now = null; set({ caret: null }); }}
    onPointerMove=${(e) => { const box = e.currentTarget.getBoundingClientRect(); look(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))); }} onPointerLeave=${() => look(0.12)} title="두 번 누르면 타임라인 끝에 놓입니다">
    <span class="pic"><canvas ref=${ref}></canvas></span>
    ${step !== null && html`<span class="bar"><i style=${{ width: `${step * 100}%` }}></i></span>`}
    <span class="cap"><span class="clip">${media.name}</span><span class="faint num">${media.dur ? minutes(media.dur) : '사진'}</span></span>
    ${doing && html`<span class="busy">${doing}</span>`}
    <button class="btn small icon off" onClick=${drop} aria-label=${`${media.name} 빼기`} title=${used ? '재료에서 빼기. 타임라인에 놓은 것도 함께 빠집니다' : '재료에서 빼기'}>${icon('close')}</button>
  </div>`;
}

function Materials() {
  use('project', 'gear', 'media', 'incoming');
  const list = Object.values(S.project.media).filter((media) => !media.lib);
  const coming = Object.entries(S.incoming ?? {});
  return html`<div class="drawer">
    <div class="media">
      <button class="btn" onClick=${pick}>${icon('plus')} 재료 넣기</button>
      ${coming.map(([id, name]) => html`<div class="faint" key=${id}>${name} 받는 중</div>`)}
      ${list.map((media) => html`<${Film} key=${media.id} media=${media} />`)}
    </div>
    ${!list.length && !coming.length && html`<div class="empty"><b>편집할 영상을 넣어 주세요</b><span>영상, 사진, 소리 파일을 이 창에 끌어다 놓아도 됩니다. 원본 파일은 고치지 않습니다.</span></div>`}
  </div>`;
}

function Script() {
  use('project', 'words', 'gear', 'media', 'reading', 'ear', 'picked');
  const list = Object.values(S.project.media).filter((media) => !media.lib && media.hasAudio);
  const media = list.find((one) => one.id === S.media) ?? list.find((one) => one.id === S.reading?.id) ?? list[0];
  const got = media && S.words[media.id];
  const gear = media ? S.gear[media.id] ?? {} : {};
  const ref = useRef(null);
  const reading = S.reading?.id === media?.id ? S.reading : null;
  const [anchor, hook] = useState(null);
  const range = S.picked?.id === media?.id ? S.picked : null;
  const used = useMemo(() => {
    const spans = Object.values(S.project.items).filter((item) => ['main', 'over', 'voice'].includes(item.lane) && item.media === media?.id).map((item) => [item.in, sourceEnd(S.project, item)]);
    return (line) => spans.some(([a, b]) => Math.min(b, line.to) - Math.max(a, line.from) > (line.to - line.from) * 0.5);
  }, [S.project, media?.id]);
  const now = reading && got ? got.lines.findIndex((line) => line.to > reading.from) : -1;
  useEffect(() => { if (now >= 0) ref.current?.querySelector('.reading')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [now]);

  if (!media) return html`<div class="drawer"><div class="empty"><b>말이 들어 있는 재료가 없습니다</b><span>영상이나 녹음을 넣으면 말을 받아 적어서 여기에 보여 줍니다. 대본을 보고 쓸 곳을 고를 수 있습니다.</span></div></div>`;
  if (!got) {
    const model = gear.hearing === 'model';
    return html`<div class="drawer"><div class="empty">
      <b>${model ? '받아쓰기에 쓸 모델이 필요합니다' : gear.hearing === 'none' ? '받아쓰지 못했습니다' : '말을 받아 적는 중입니다'}</b>
      ${model && html`<span>한 번만 받으면(239MB) 그다음부터는 이 컴퓨터 안에서 받아 적습니다.</span>
        ${S.ear.step > 0 && S.ear.step < 1 ? html`<div class="meter" style=${{ width: '100%' }}><i style=${{ width: `${S.ear.step * 100}%` }}></i></div>` : html`<button class="btn main" onClick=${() => post('/api/ear').then(() => set({ ear: { ...S.ear, step: 0.001 } }), oops)}>${icon('down')} 모델 받기</button>`}`}
      ${gear.hearing > 0 && gear.hearing < 1 && html`<div class="meter" style=${{ width: '100%' }}><i style=${{ width: `${gear.hearing * 100}%` }}></i></div>`}
    </div></div>`;
  }
  const choose = (line, i, event) => {
    const from = event.shiftKey && anchor !== null ? got.lines[Math.min(anchor, i)].from : line.from;
    const to = event.shiftKey && anchor !== null ? got.lines[Math.max(anchor, i)].to : line.to;
    if (!event.shiftKey) hook(i);
    const same = range && !event.shiftKey && range.from === line.from && range.to === line.to;
    set({ picked: same ? null : { id: media.id, from, to }, media: media.id, select: [] });
  };
  const put = () => { const a = Math.max(0, range.from - 0.06); place({ media: media.id, from: a, to: Math.min(media.dur, range.to + 0.1) }, 'main', null); set({ picked: null, media: '' }); };
  return html`<div class="drawer" ref=${ref}>
    ${list.length > 1 && html`<select class="field" style=${{ marginBottom: '8px' }} value=${media.id} onChange=${(e) => set({ media: e.target.value, reading: null })} aria-label="재료">${list.map((one) => html`<option value=${one.id}>${one.name}</option>`)}</select>`}
    <div class="script">
      ${got.lines.map((line, i) => html`${i > 0 && line.from - got.lines[i - 1].to > 1.2 && html`<div class="rest num" key=${`r${i}`}>${(line.from - got.lines[i - 1].to).toFixed(1)}초 쉼</div>`}
        <button class=${`line ${used(line) ? 'used' : ''} ${range && line.from >= range.from - 0.01 && line.to <= range.to + 0.01 ? 'picked' : ''} ${i === now ? 'reading' : ''}`} key=${i} style=${{ '--by': colorOf(reading?.by) }} onClick=${(e) => choose(line, i, e)}><time class="num">${minutes(line.from)}</time><span>${line.text}</span></button>`)}
      ${!got.lines.length && html`<div class="empty"><b>말이 없습니다</b></div>`}
    </div>
    ${range && html`<div class="dock"><span class="num dim" style=${{ flex: 1 }}>${(range.to - range.from).toFixed(1)}초 고름</span><button class="btn small" onClick=${put}>끝에 놓기</button></div>`}
  </div>`;
}

const listen = new Audio();
function SoundList() {
  use('sounds', 'project');
  const [query, find] = useState('');
  const [playing, turn] = useState('');
  useEffect(() => { listen.onended = () => turn(''); return () => { listen.pause(); }; }, []);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = S.sounds.filter((sound) => words.every((word) => `${sound.name} ${sound.about}`.toLowerCase().includes(word)));
  const hear = (name) => { if (playing === name) { listen.pause(); turn(''); return; } listen.src = `/hear/${encodeURIComponent(name)}`; listen.play().catch(() => turn('')); turn(name); };
  return html`<div class="drawer">
    <input class="search" placeholder="종이, 돈, 놀람" value=${query} onInput=${(e) => find(e.target.value)} aria-label="소리 찾기" />
    <div class="sounds" style=${{ marginTop: '8px' }}>${list.slice(0, 160).map((sound) => html`<div class="snd" key=${sound.name} draggable="true" onDragStart=${(e) => { cargo.now = { sound: sound.name }; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', sound.name); }} onDragEnd=${() => { cargo.now = null; set({ caret: null }); }}>
      <button class="btn bare small icon" onClick=${() => hear(sound.name)} aria-label=${`${sound.name} 들어 보기`}>${icon(playing === sound.name ? 'pause' : 'play')}</button>
      <span>${sound.name}<small>${sound.about}</small></span>
      <button class="btn bare small icon" onClick=${() => place({ sound: sound.name }, 'sfx', Math.round(player.f))} aria-label=${`${sound.name} 넣기`} title="재생 위치에 넣기">${icon('plus')}</button>
    </div>`)}</div>
    ${!list.length && html`<div class="empty"><b>맞는 소리가 없습니다</b><span>다른 말로 찾거나, 설정에서 내 효과음 폴더를 고르면 함께 찾습니다.</span></div>`}
  </div>`;
}

const TABS = { media: ['재료', Materials], script: ['대본', Script], sounds: ['소리', SoundList], props: ['속성', Props] };
export function Shelf() {
  use('tab');
  const Body = TABS[S.tab][1];
  return html`<aside class="shelf" aria-label="재료와 속성">
    <div class="tabs" role="tablist">${Object.entries(TABS).map(([id, [name]]) => html`<button key=${id} role="tab" data-tab=${id} aria-selected=${S.tab === id} onClick=${() => set({ tab: id })}>${name}</button>`)}</div>
    <${Body} />
  </aside>`;
}
