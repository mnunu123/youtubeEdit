// 에이전트가 도구를 부르면 실제로 편집하는 손.
// 한 번에 여러 개를 고쳐 달라고 해도 사람이 눈으로 따라갈 수 있게 하나씩, 어디를 만지는지 먼저 알리고 나서 고친다.
import { OpError, inspect } from '../../shared/ops.js';
import { FRAMES, LANES, audible, clock, end, framesFor, isSound, mainOf, onLane, sourceEnd, spoken, total } from '../../shared/project.js';
import { newKey } from '../studio.js';
import { PEAKS } from '../media/shelf.js';
import { spread } from '../media/eyes.js';

const PACE = { slow: 1100, normal: 560, fast: 90 }; // 첫 손놀림에 두는 틈(0.001초)
const KIND = { 말: 'talk', 해설: 'tell', 제목: 'title' };
const LANE = { 효과음: 'sfx', 목소리: 'voice', 음악: 'music' };
const MOST = 15000; // 도구 하나가 돌려주는 글의 길이. 이보다 길면 Claude Code가 받지 못한다
const none = (value) => (value === 'none' || value === 'cut' ? '' : value);
const given = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
const wait = (ms, signal) => new Promise((resolve) => {
  if (ms <= 0 || signal?.aborted) { resolve(); return; }
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});
const short = (text, max = 16) => { const line = String(text ?? '').replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max)}…` : line; };

export class Hands {
  /**
   * @param push 화면에 소식을 보내는 함수
   * @param watching 지금 보고 있는 창이 있는지. 없으면 기다리지 않고 바로바로 한다
   */
  constructor({ studio, eyes, sounds, settings, push, watching = () => true }) {
    Object.assign(this, { studio, eyes, sounds, settings, push, watching });
    this.pictures = new Map();
  }

  get p() { return this.studio.project; }

  /** 도구 하나를 부르는 동안의 손. 이 안에서 한 일은 한 묶음으로 되돌린다 */
  grip(by, signal) {
    const group = newKey();
    const base = this.watching() ? PACE[this.settings.value.pace] ?? PACE.normal : 0;
    let count = 0;
    return {
      by, group, signal,
      halted: () => signal?.aborted === true,
      /** 어디로 가서 무엇을 하는지 알리고, 도착할 만큼 기다린다. 여러 번이면 점점 빨라진다 */
      reach: async (act) => {
        const ms = Math.round(base * (count === 0 ? 1 : count < 6 ? 0.42 : count < 24 ? 0.24 : 0.14));
        count += 1;
        const id = newKey();
        this.push('act', { id, by, ms, ...act });
        this.onReach?.(by, act.text);
        await wait(ms, signal);
        return id;
      },
      do: (op, label, act = null) => {
        if (signal?.aborted) throw new OpError('사람이 멈췄다. 하던 일을 그만두고 새 지시를 기다려라.');
        return this.studio.do(op, { by, group, label, act });
      },
      rest: (share = 0.5) => wait(base * share, signal),
    };
  }

  F(seconds) { return Math.round(Number(seconds) * this.p.fps); }
  S(frames) { return (frames / this.p.fps).toFixed(2); }

  item(id, lanes = null) {
    const item = this.p.items[String(id)];
    if (!item) throw new OpError(`${id}는 없는 번호다. see_timeline으로 지금 번호를 확인하라.`);
    if (lanes && !lanes.includes(item.lane)) throw new OpError(`${id}는 ${LANES[item.lane].name}이다. 이 도구는 ${lanes.map((lane) => LANES[lane].name).join(', ')}에만 쓴다.`);
    return item;
  }

  media(id) {
    return this.p.media[String(id)] ?? (() => { throw new OpError(`재료 ${id}가 없다. see_timeline의 재료 목록을 보라.`); })();
  }

  /** @returns {{ text, images?, label?, ids? }} label은 기록에 남는 한 줄 */
  async run(by, name, input, signal) {
    const work = TOOLS[name];
    if (!work) throw new OpError(`없는 도구: ${name}`);
    return work.call(this, input ?? {}, this.grip(by, signal));
  }

  picture(by, data, note) {
    const id = newKey();
    this.pictures.set(id, data);
    if (this.pictures.size > 60) this.pictures.delete(this.pictures.keys().next().value);
    this.push('peek', { id, by, ...note });
    return id;
  }

  // 글로 보여 주기 -------------------------------------------------------------

  timeline({ start = null, end: stop = null } = {}) {
    const { p } = this;
    const S = (f) => this.S(f);
    const a = start === null ? 0 : this.F(start);
    const b = stop === null ? Infinity : this.F(stop);
    const near = (item) => end(item) > a && item.at < b;
    const speech = spoken(p, this.studio.words());
    const said = (id) => speech.filter((word) => word.item === id).map((word) => (word.cut ? `<${word.text}>` : word.text)).join(' ');
    const out = [`영상 "${p.name}" 길이 ${S(total(p))}초, ${p.w}x${p.h}, 화면 틀 ${p.frame}(${FRAMES[p.frame]?.name}), 영상 자리 x${p.win.x} y${p.win.y} ${p.win.w}x${p.win.h}, 함께 움직이기 ${p.link ? '켜짐' : '꺼짐'}, 소리 목표 ${p.loud} LUFS`];
    out.push('', '재료');
    const mine = Object.values(p.media).filter((media) => !media.lib);
    if (!mine.length) out.push('  (없음. 사람이 재료를 넣어야 한다)');
    for (const media of mine) {
      const gear = this.studio.gear.get(media.id) ?? {};
      const heard = !media.hasAudio ? '소리 없음' : gear.words ? '받아쓰기 있음' : gear.hearing === 'model' ? '받아쓰기 모델을 아직 받지 않음' : gear.hearing === 'none' ? '받아쓰기 안 됨' : '받아쓰는 중';
      out.push(`  ${media.id} ${{ video: '영상', audio: '소리', image: '사진' }[media.kind]}${media.dur ? ` ${media.dur.toFixed(1)}초` : ''}${media.w ? ` ${media.w}x${media.h}` : ''} ${heard} "${media.name}"`);
    }
    if (p.people.length) out.push('', `사람마다의 자막 색: ${p.people.map((person) => `${person.name} ${person.color}`).join(', ')}`);
    const titles = onLane(p, 'title');
    out.push('', '제목');
    out.push(...(titles.length ? titles.map((item) => `  ${item.id} ${item.full ? '처음~끝' : `${S(item.at)}~${S(end(item))}`} ${item.lines.map((line) => `"${line.text}"`).join(' / ')}`) : ['  (없음)']));
    out.push('', '화면 (번호 완성본의 초 | 재료 원본의 초 | 화면 잡기 | 들리는 말. <낱말>은 잘린 말)');
    const clips = mainOf(p);
    if (!clips.length) out.push('  (비어 있음)');
    for (const item of clips.filter(near)) out.push(`  ${item.id} ${S(item.at)}~${S(end(item))} | ${item.media ? `${item.media} ${item.in.toFixed(2)}~${sourceEnd(p, item).toFixed(2)}${item.speed !== 1 ? ` ${item.speed}배` : ''}` : '검은 화면'} | ${this.framing(item)} | ${audible(p, item) ? `${item.volume ? `${item.volume}dB ` : ''}${said(item.id) || '(말 없음)'}` : '소리 끔'}${item.note ? ` [${item.note}]` : ''}`);
    const overs = onLane(p, 'over').filter(near);
    if (overs.length) out.push('', '덧화면', ...overs.map((item) => `  ${item.id} ${S(item.at)}~${S(end(item))} | ${item.media} ${item.in.toFixed(2)}부터 | ${item.box ? '작은 창' : '가득'}`));
    const caps = onLane(p, 'caption').filter(near);
    out.push('', '자막 (번호 완성본의 초 종류/사람 글)');
    out.push(...(caps.length ? caps.map((item) => `  ${item.id} ${S(item.at)}~${S(end(item))} ${item.kind === 'tell' ? '해설' : '말'}${item.who ? `/${item.who}` : ''} ${item.text.replaceAll('\n', ' \\n ')}${item.tag ? ` (이름표 ${item.tag})` : ''}`) : ['  (없음)']));
    const drawn = onLane(p, 'graphic').filter(near);
    if (drawn.length) out.push('', '그래픽', ...drawn.map((item) => `  ${item.id} ${S(item.at)}~${S(end(item))} ${item.kind}${item.text ? ` "${item.text}"` : ''}${item.rect ? ` x${item.rect.x} y${item.rect.y} ${item.rect.w}x${item.rect.h}` : ''}`));
    const sounds = Object.values(p.items).filter((item) => isSound(item.lane) && near(item)).sort((x, y) => x.at - y.at);
    out.push('', '소리');
    out.push(...(sounds.length ? sounds.map((item) => `  ${item.id} ${S(item.at)}~${S(end(item))} ${LANES[item.lane].name} "${p.media[item.media]?.name}" ${item.volume}dB${item.lane === 'voice' ? ` ${said(item.id)}` : ''}`) : ['  (없음)']));
    return out.join('\n');
  }

  framing(item) {
    const { cam, camTo } = item;
    const one = (c) => `당김 ${c.zoom} (${c.x}, ${c.y})`;
    return `${one(cam)}${camTo ? ` → ${one(camTo)}` : ''}${item.fit !== 'cover' ? ` ${item.fit}` : ''}${item.fx ? ` ${item.fx}` : ''}${item.enter ? ` ${item.enter}로 들어옴` : ''}`;
  }

  /** 조각마다의 말소리 크기(dB). 파형에서 큰 쪽 셋 가운데 하나를 고른다 */
  async levels(shelf) {
    const out = [];
    for (const item of mainOf(this.p)) {
      const media = this.p.media[item.media];
      if (!media || !audible(this.p, item)) continue;
      const peaks = await shelf.peaks(media);
      if (!peaks) continue;
      const part = [...peaks.subarray(Math.floor(item.in * PEAKS), Math.ceil(sourceEnd(this.p, item) * PEAKS))].sort((a, b) => b - a);
      const top = part[Math.floor(part.length * 0.2)] ?? 0;
      if (top > 40) out.push({ id: item.id, at: item.at, db: (top / 255 - 1) * 48 + item.volume });
    }
    return out;
  }
}

/**
 * 말을 자막 크기로 나눈다
 * @param stop(조각의 번호) 그 화면 조각이 끝나는 장. 자막이 다음 장면으로 넘어가지 않게 한다
 */
export function chunk(speech, fps, most = 14, stop = () => Infinity) {
  const out = [];
  const letters = (text) => [...text.replace(/[\s.,!?…]/g, '')].length;
  for (const word of speech) {
    const last = out.at(-1);
    const text = word.text.replace(/[.,]+$/, '');
    if (!text) continue;
    const rest = last ? word.at - last.to : 0;
    const full = last && (letters(last.text) + letters(text) > most || (letters(last.text) >= most * 0.55 && rest > fps * 0.16));
    if (!last || rest > fps * 0.34 || last.stop || full) out.push({ at: word.at, to: word.to, text, item: word.item });
    else { last.text += ` ${text}`; last.to = word.to; last.item = word.item; }
    out.at(-1).stop = /[.!?…]$/.test(word.text);
  }
  out.forEach((cap, i) => {
    const next = out[i + 1];
    cap.at = Math.max(0, Math.round(cap.at - 1));
    let until = cap.to + fps * 0.22;
    if (next && next.at - cap.to < fps * 0.45) until = next.at - 1; // 짧은 틈은 이어 붙여서 깜빡이지 않게 한다
    cap.to = Math.min(stop(cap.item), Math.round(Math.max(cap.at + fps * 0.42, until)));
    if (next) cap.to = Math.min(cap.to, Math.round(next.at - 1));
  });
  return out.filter((cap) => cap.to - cap.at >= 3);
}

const TOOLS = {
  async see_timeline(input, me) {
    await me.reach({ verb: 'read', spot: { kind: 'lanes' }, text: '타임라인 살펴보기' });
    const text = this.timeline(input);
    if (text.length <= MOST * 1.4) return { text };
    return { text: `${text.slice(0, text.lastIndexOf('\n', MOST * 1.4))}\n(길어서 여기까지만 적었다. start와 end로 구간을 나눠서 다시 보라. 전체 ${this.S(total(this.p))}초)` };
  },

  async read_words({ media: id, from = 0, to = Infinity, detail = 'lines' }, me) {
    const media = this.media(id);
    const words = this.studio.gear.get(media.id)?.words;
    if (!words) return { text: media.hasAudio ? `${id}의 받아쓰기가 아직 없다. 준비 중이면 조금 뒤에 다시 부르고, 급하면 look_source로 화면을 보고 정하라.` : `${id}에는 소리가 없다.` };
    const list = (detail === 'words' ? words.words : words.lines).filter((line) => line.to > from && line.from < to);
    const parts = Math.min(5, Math.ceil(list.length / 6));
    for (let i = 0; i < parts; i += 1) await me.reach({ verb: 'read', spot: { kind: 'words', id: media.id, from: list[Math.floor((i * list.length) / parts)]?.from ?? 0 }, text: `대본 읽기: ${short(list[Math.floor((i * list.length) / parts)]?.text, 14)}` });
    let last = null;
    let size = 0;
    const out = [];
    for (const line of list) {
      if (size > MOST) { out.push(`(길어서 여기까지만 적었다. 전체는 ${media.dur.toFixed(0)}초다. 이어서 보려면 from을 ${line.from.toFixed(1)}로 해서 다시 부르라)`); break; }
      if (detail !== 'words' && last && line.from - last.to >= 0.8) out.push(`    (${(line.from - last.to).toFixed(1)}초 쉼)`);
      out.push(`${line.from.toFixed(2)}~${line.to.toFixed(2)} ${line.text}`);
      size += out.at(-1).length + 1;
      last = line;
    }
    return { text: out.join('\n') || '이 구간에는 말이 없다.' };
  },

  async skim_source({ media: id, from = 0, to }, me) {
    const media = this.media(id);
    if (media.kind !== 'video') return { text: '영상만 훑을 수 있다.' };
    await me.reach({ verb: 'look', spot: { kind: 'media', id: media.id, from, to: to ?? media.dur }, text: '원본 훑어보기' });
    const image = await this.eyes.skim(media, { from, to: Math.min(to ?? media.dur, media.dur) });
    if (!image) return { text: '작은 그림을 아직 만들고 있다. 조금 뒤에 다시 부르거나 look_source를 쓰라.' };
    this.picture(me.by, image, { what: 'source', media: media.id, text: `원본 전체 훑어보기` });
    return { text: `${media.id}를 ${from}초부터 ${(to ?? media.dur).toFixed(1)}초까지 고르게 훑은 그림. 그림 위의 숫자는 원본의 시각이다.`, images: [image] };
  },

  async look_source({ media: id, at = [] }, me) {
    const media = this.media(id);
    if (media.kind === 'audio') return { text: '소리 파일은 볼 수 없다.' };
    const times = (media.kind === 'image' ? [0] : at.map(Number).filter(Number.isFinite)).slice(0, 12);
    if (!times.length) return { text: 'at에 볼 순간을 적어라.' };
    await me.reach({ verb: 'look', spot: { kind: 'media', id: media.id, from: times[0], to: times.at(-1) }, text: `원본 ${times.length === 1 ? `${times[0].toFixed(1)}초` : `${times.length}장면`} 보기` });
    const image = await this.eyes.sources(media, times);
    if (!image) return { text: '그림을 꺼내지 못했다.' };
    this.picture(me.by, image, { what: 'source', media: media.id, text: `원본에서 ${times.length}장면 보는 중` });
    return { text: `${media.id}의 ${times.map((t) => `${t.toFixed(1)}초`).join(', ')}. 원본은 ${media.w}x${media.h}이고, 화면 틀에는 ${this.p.win.w}x${this.p.win.h}만큼 잘려 들어간다.`, images: [image] };
  },

  async look_cut({ at = null, start = null, end: stop = null, count = 8 }, me) {
    const whole = total(this.p);
    if (!whole) return { text: '타임라인이 비어 있다.' };
    const frames = (at?.length ? at.map((t) => this.F(t)) : spread(this.p, start ?? 0, stop ?? whole / this.p.fps, Math.min(12, Math.max(1, count)))).map((f) => Math.min(whole - 1, Math.max(0, f))).slice(0, 12);
    await me.reach({ verb: 'look', spot: { kind: 'stage', at: frames[0] }, text: frames.length === 1 ? `${this.S(frames[0])}초 화면 확인` : `편집본 ${frames.length}장면 확인` });
    const image = await this.eyes.sheet(this.p, frames);
    this.picture(me.by, image, { what: 'cut', at: frames, text: `편집본 ${frames.length}장면 확인 중` });
    return { text: `지금 편집된 화면. 그림 위의 시각은 완성본의 분:초이다. ${frames.map((f) => `${this.S(f)}초`).join(', ')}`, images: [image] };
  },

  async add_clips({ clips = [], before, after }, me) {
    if (!clips.length) return { text: 'clips가 비어 있다.' };
    const { p } = this;
    const order = mainOf(p);
    let index = null;
    if (before) index = order.findIndex((clip) => clip.id === this.item(before, ['main']).id);
    if (after) index = order.findIndex((clip) => clip.id === this.item(after, ['main']).id) + 1;
    const made = [];
    for (const raw of clips) {
      const media = raw.media ? this.media(raw.media) : null;
      if (media?.kind === 'audio') throw new OpError(`${media.id}는 소리라서 화면 줄에 놓을 수 없다. add_sound를 쓰라.`);
      const from = Math.max(0, Number(raw.from) || 0);
      const to = Number(raw.to);
      if (!(to > from)) throw new OpError(`from(${raw.from})보다 to(${raw.to})가 커야 한다.`);
      if (media?.dur && from >= media.dur) throw new OpError(`${media.id}는 ${media.dur.toFixed(1)}초까지만 있다.`);
      const now = mainOf(this.p);
      const place = index === null || index >= now.length ? (now.length ? end(now.at(-1)) : 0) : now[index].at;
      const len = framesFor(this.p, from, media?.dur ? Math.min(to, media.dur) : to, raw.speed ?? 1);
      const act = await me.reach({ verb: 'add', carry: media ? { id: media.id, from, to } : null, spot: { kind: 'span', lane: 'main', at: place, to: place + len }, text: raw.why ? `${short(raw.why, 12)} 놓기` : `${from.toFixed(1)}~${to.toFixed(1)}초 놓기` });
      const { ids } = me.do({ type: 'main.insert', index, clips: [given({ media: media?.id ?? '', in: media?.kind === 'image' ? 0 : from, len, cam: { zoom: raw.zoom ?? 1, x: raw.x ?? 0.5, y: raw.y ?? 0.5 }, mute: raw.mute, speed: raw.speed, note: raw.why })] }, `화면 ${clips.length}조각 놓기`, act);
      made.push(ids[0]);
      if (index !== null) index += 1;
    }
    await me.rest();
    const all = made.map((id) => this.p.items[id]);
    return { text: `놓았다: ${all.map((clip) => `${clip.id} ${this.S(clip.at)}~${this.S(end(clip))}`).join(', ')}. 전체 ${this.S(total(this.p))}초.`, label: made.length === 1 ? `${all[0].note ? `"${all[0].note}" ` : ''}화면 한 조각을 놓았습니다` : `화면 ${made.length}조각을 놓았습니다`, ids: made };
  },

  async trim_clip({ clip: id, from, to }, me) {
    const clip = this.item(id, ['main', 'over', 'voice', 'sfx', 'music']);
    const head = from === undefined || from === null ? 0 : Math.round(((Number(from) - clip.in) / clip.speed) * this.p.fps);
    const tail = to === undefined || to === null ? 0 : Math.round(((sourceEnd(this.p, clip) - Number(to)) / clip.speed) * this.p.fps);
    if (!head && !tail) return { text: `${id}는 이미 그 구간이다.` };
    const old = clip.len;
    const bits = [];
    if (tail) {
      const act = await me.reach({ verb: tail > 0 ? 'cut' : 'grow', spot: { kind: 'item', id, edge: 'end', cut: Math.max(0, tail) }, text: `${id} 뒤 ${this.S(Math.abs(tail))}초 ${tail > 0 ? '자르기' : '늘리기'}` });
      me.do({ type: 'trim', id, tail }, `${id} 다듬기`, act);
      bits.push(`뒤 ${this.S(Math.abs(tail))}초`);
    }
    if (head) {
      const act = await me.reach({ verb: head > 0 ? 'cut' : 'grow', spot: { kind: 'item', id, edge: 'start', cut: Math.max(0, head) }, text: `${id} 앞 ${this.S(Math.abs(head))}초 ${head > 0 ? '자르기' : '늘리기'}` });
      me.do({ type: 'trim', id, head }, `${id} 다듬기`, act);
      bits.unshift(`앞 ${this.S(Math.abs(head))}초`);
    }
    await me.rest();
    const now = this.p.items[id];
    return { text: `${id}는 이제 ${this.S(now.at)}~${this.S(end(now))}초이고 원본 ${now.in.toFixed(2)}~${sourceEnd(this.p, now).toFixed(2)}초를 쓴다. 전체 ${this.S(total(this.p))}초.`, label: `${id}의 ${bits.join(', ')}를 ${now.len < old ? '잘랐습니다' : now.len > old ? '늘렸습니다' : '옮겼습니다'}`, ids: [id] };
  },

  async split_clip({ clip: id, at }, me) {
    const clip = this.item(id);
    const act = await me.reach({ verb: 'cut', spot: { kind: 'time', lane: clip.lane, at: this.F(at) }, text: `${id}를 ${Number(at).toFixed(1)}초에서 나누기` });
    const { ids } = me.do({ type: 'split', id, at: this.F(at) }, `${id} 나누기`, act);
    await me.rest();
    return { text: `${ids[0]}와 ${ids[1]}로 나눴다.`, label: `${id}를 ${Number(at).toFixed(1)}초에서 둘로 나눴습니다`, ids };
  },

  async cut_out({ start, end: stop, why }, me) {
    const a = this.F(start);
    const b = Math.min(total(this.p), this.F(stop));
    if (b - a < 1) return { text: '들어낼 구간이 없다.' };
    const act = await me.reach({ verb: 'erase', spot: { kind: 'span', lane: 'all', at: a, to: b }, text: `${this.S(b - a)}초 들어내기${why ? `: ${short(why, 10)}` : ''}` });
    const { gone } = me.do({ type: 'time.cut', from: a, to: b }, `${this.S(b - a)}초 들어내기`, act);
    await me.rest();
    return { text: `${this.S(b - a)}초를 들어냈다. 전체 ${this.S(total(this.p))}초.${gone.length ? ` 함께 지워진 것: ${gone.join(', ')}` : ''}`, label: `${this.S(a)}초부터 ${this.S(b - a)}초를 들어냈습니다${why ? ` (${short(why, 20)})` : ''}`, at: a };
  },

  async move_clip({ clip: id, before, after }, me) {
    const clip = this.item(id, ['main']);
    const rest = mainOf(this.p).filter((other) => other.id !== id);
    const target = this.item(before ?? after ?? '', ['main']);
    const to = rest.findIndex((other) => other.id === target.id) + (before ? 0 : 1);
    if (to < 0 || target.id === id) return { text: 'before나 after에 다른 화면 조각의 번호를 적어라.' };
    const place = to < rest.length ? this.p.items[rest[to].id].at : total(this.p);
    const act = await me.reach({ verb: 'move', spot: { kind: 'item', id }, to: { kind: 'time', lane: 'main', at: place }, text: `${id}를 ${this.S(place)}초로 옮기기` });
    me.do({ type: 'main.move', id, to }, `${id} 옮기기`, act);
    await me.rest();
    const now = this.p.items[id];
    return { text: `${id}는 이제 ${this.S(now.at)}~${this.S(end(now))}초에 있다. 순서: ${mainOf(this.p).map((other) => other.id).join(' ')}`, label: `${id}를 ${this.S(clip.at)}초에서 ${this.S(now.at)}초로 옮겼습니다`, ids: [id] };
  },

  async swap_clip({ clip: id, media: key, from, to, zoom, x, y, mute }, me) {
    const clip = this.item(id, ['main']);
    const media = this.media(key);
    const act = await me.reach({ verb: 'swap', carry: { id: media.id, from, to: to ?? from + clip.len / this.p.fps }, spot: { kind: 'item', id }, text: `${id}의 화면 바꾸기` });
    const { gone } = me.do({ type: 'main.replace', id, clip: given({ media: media.id, in: Number(from), len: to === undefined ? undefined : framesFor(this.p, Number(from), Number(to)), speed: 1, cam: { zoom: zoom ?? 1, x: x ?? 0.5, y: y ?? 0.5 }, mute: mute ?? clip.mute }) }, `${id} 화면 바꾸기`, act);
    await me.rest();
    return { text: `${id}가 ${media.id} ${Number(from).toFixed(2)}초부터로 바뀌었다.${gone.length ? ` 함께 지워진 것: ${gone.join(', ')}` : ''}`, label: `${id}의 화면을 다른 장면으로 바꿨습니다`, ids: [id] };
  },

  async frame_clip({ clips = [], zoom, x, y, to, fit, effect, enter, enter_seconds: seconds, bright, contrast, saturation }, me) {
    for (const id of clips) {
      const clip = this.item(id, ['main', 'over']);
      const cam = { zoom: zoom ?? clip.cam.zoom, x: x ?? clip.cam.x, y: y ?? clip.cam.y };
      const act = await me.reach({ verb: 'frame', spot: { kind: 'stage', at: clip.at + Math.min(6, clip.len >> 1), item: id }, also: { kind: 'item', id }, text: zoom !== undefined && zoom !== clip.cam.zoom ? `${id} ${zoom > clip.cam.zoom ? '당기기' : '풀기'} ${zoom}배` : `${id} 화면 잡기` });
      me.do({ type: 'set', id, patch: given({ cam, camTo: to === undefined ? undefined : to ? { zoom: to.zoom ?? cam.zoom, x: to.x ?? cam.x, y: to.y ?? cam.y } : null, fit, fx: effect === undefined ? undefined : none(effect), enter: enter === undefined ? undefined : none(enter), enterLen: seconds === undefined ? undefined : this.F(seconds), tone: bright === undefined && contrast === undefined && saturation === undefined ? undefined : { bright: bright ?? clip.tone?.bright ?? 1, contrast: contrast ?? clip.tone?.contrast ?? 1, sat: saturation ?? clip.tone?.sat ?? 1 } }) }, `화면 잡기`, act);
    }
    await me.rest();
    return { text: `${clips.map((id) => `${id} ${this.framing(this.p.items[id])}`).join(', ')}`, label: `${clips.length === 1 ? clips[0] : `${clips.length}조각`}의 화면을 새로 잡았습니다`, ids: clips };
  },

  async set_clip({ clips = [], speed, volume, mute, fade_in: rise, fade_out: fall }, me) {
    for (const id of clips) {
      this.item(id, ['main', 'over']);
      const act = await me.reach({ verb: speed !== undefined ? 'speed' : 'volume', spot: { kind: 'item', id }, text: speed !== undefined ? `${id} ${speed}배로` : mute ? `${id} 소리 끄기` : `${id} 소리 맞추기` });
      me.do({ type: 'set', id, patch: given({ speed, volume, mute, fadeIn: rise === undefined ? undefined : this.F(rise), fadeOut: fall === undefined ? undefined : this.F(fall) }) }, '빠르기와 소리', act);
    }
    await me.rest();
    return { text: `바꿨다. 전체 ${this.S(total(this.p))}초.`, label: `${clips.length === 1 ? clips[0] : `${clips.length}조각`}의 ${speed !== undefined ? `빠르기를 ${speed}배로` : '소리를'} 맞췄습니다`, ids: clips };
  },

  async add_overlay({ media: key, from = 0, at, seconds, zoom, x, y, box, sound = false, fade = 0 }, me) {
    const media = this.media(key);
    const place = this.F(at);
    const len = Math.max(1, this.F(seconds));
    const act = await me.reach({ verb: 'add', carry: { id: media.id, from, to: from + Number(seconds) }, spot: { kind: 'span', lane: 'over', at: place, to: place + len }, text: '덧화면 얹기' });
    const { ids } = me.do({ type: 'add', items: [{ lane: 'over', media: media.id, in: Number(from), at: place, len, cam: { zoom: zoom ?? 1, x: x ?? 0.5, y: y ?? 0.5 }, box: box ?? null, mute: !sound, fadeIn: this.F(fade), fadeOut: this.F(fade) }] }, '덧화면 얹기', act);
    await me.rest();
    return { text: `${ids[0]}를 ${this.S(place)}~${this.S(place + this.p.items[ids[0]].len)}초에 얹었다.`, label: '덧화면을 얹었습니다', ids };
  },

  async add_captions({ captions = [] }, me) {
    const made = [];
    for (const raw of captions) {
      const at = this.F(raw.start);
      const len = Math.max(3, this.F(raw.end) - at);
      const act = await me.reach({ verb: 'write', spot: { kind: 'span', lane: 'caption', at, to: at + len }, text: short(raw.text, 18), typed: String(raw.text ?? '') });
      const { ids } = me.do({ type: 'add', items: [given({ lane: 'caption', at, len, text: raw.text, kind: KIND[raw.kind] ?? 'talk', who: raw.who, tag: raw.tag, marks: raw.marks?.map((mark) => ({ color: '#FFCC00', ...mark })), size: raw.size, color: raw.color, anim: raw.anim === undefined ? undefined : none(raw.anim) })] }, `자막 ${captions.length}장 달기`, act);
      made.push(ids[0]);
    }
    await me.rest();
    return { text: `자막 ${made.length}장을 달았다: ${made[0]}~${made.at(-1)}`, label: made.length === 1 ? `"${short(captions[0].text)}" 자막을 달았습니다` : `자막 ${made.length}장을 달았습니다`, ids: made };
  },

  async captions_from_speech({ start = 0, end: stop = Infinity, max_letters: most = 14, who = '' }, me) {
    const a = this.F(start);
    const b = Number.isFinite(stop) ? this.F(stop) : Infinity;
    const speech = this.studio.speech().filter((word) => word.at >= a - 1 && word.at < b && word.cut !== 'head');
    if (!speech.length) return { text: '이 구간에는 받아쓴 말이 없다. 받아쓰기가 준비됐는지, 화면 조각의 소리가 켜져 있는지 확인하라.' };
    const old = onLane(this.p, 'caption').filter((cap) => cap.at < b && end(cap) > a + 1).map((cap) => cap.id);
    if (old.length) {
      const act = await me.reach({ verb: 'erase', spot: { kind: 'items', ids: old }, text: `옛 자막 ${old.length}장 걷기` });
      me.do({ type: 'remove', ids: old }, '말로 자막 달기', act);
    }
    const made = [];
    for (const cap of chunk(speech, this.p.fps, most, (id) => (this.p.items[id] ? end(this.p.items[id]) : Infinity))) {
      const act = await me.reach({ verb: 'write', spot: { kind: 'span', lane: 'caption', at: cap.at, to: cap.to }, text: short(cap.text, 18), typed: cap.text });
      made.push(me.do({ type: 'add', items: [{ lane: 'caption', at: cap.at, len: cap.to - cap.at, text: cap.text, who }] }, '말로 자막 달기', act).ids[0]);
    }
    await me.rest();
    return { text: `말에 맞춰 자막 ${made.length}장을 달았다. 받아쓰기가 틀린 곳을 문맥으로 찾아 고쳐라.\n${made.map((id) => { const cap = this.p.items[id]; return `${id} ${this.S(cap.at)}~${this.S(end(cap))} ${cap.text}`; }).join('\n')}`, label: `말에 맞춰 자막 ${made.length}장을 달았습니다`, ids: made };
  },

  async edit_captions({ edits = [] }, me) {
    const done = [];
    for (const raw of edits) {
      const cap = this.item(raw.id, ['caption']);
      const act = await me.reach({ verb: raw.text !== undefined ? 'rewrite' : 'touch', spot: { kind: 'item', id: cap.id }, text: raw.text !== undefined ? short(raw.text, 18) : `${cap.id} 자막 손보기`, ...(raw.text !== undefined ? { typed: String(raw.text) } : {}) });
      const patch = given({ text: raw.text, kind: raw.kind === undefined ? undefined : KIND[raw.kind], who: raw.who, tag: raw.tag, marks: raw.marks?.map((mark) => ({ color: '#FFCC00', ...mark })), size: raw.size, color: raw.color, anim: raw.anim === undefined ? undefined : none(raw.anim), pos: raw.x !== undefined || raw.y !== undefined ? { x: raw.x ?? cap.pos?.x ?? this.p.w / 2, y: raw.y ?? cap.pos?.y ?? this.p.styles[cap.kind].y } : undefined });
      if (Object.keys(patch).length) me.do({ type: 'set', id: cap.id, patch }, `자막 고치기`, act);
      if (raw.start !== undefined || raw.end !== undefined) {
        const at = raw.start === undefined ? cap.at : this.F(raw.start);
        me.do({ type: 'place', id: cap.id, at, len: Math.max(3, (raw.end === undefined ? end(cap) : this.F(raw.end)) - at) }, `자막 고치기`, act);
      }
      done.push(cap.id);
    }
    await me.rest();
    return { text: done.map((id) => { const cap = this.p.items[id]; return `${id} ${this.S(cap.at)}~${this.S(end(cap))} ${cap.text}`; }).join('\n'), label: done.length === 1 ? `자막을 "${short(this.p.items[done[0]].text)}"${edits[0].text !== undefined ? '로 고쳤습니다' : '에서 손봤습니다'}` : `자막 ${done.length}장을 고쳤습니다`, ids: done };
  },

  async set_people({ people = [] }, me) {
    const act = await me.reach({ verb: 'color', spot: { kind: 'lane', lane: 'caption' }, text: '사람마다 자막 색 정하기' });
    me.do({ type: 'project', patch: { people } }, '자막 색 정하기', act);
    return { text: `정했다: ${this.p.people.map((person) => `${person.name} ${person.color}`).join(', ')}. 자막마다 who를 적어야 색이 나온다.`, label: `자막 색을 정했습니다: ${this.p.people.map((person) => person.name).join(', ')}` };
  },

  async set_style({ target, font, weight, size, color, y, box, stroke, anim, lines }, me) {
    const key = KIND[target];
    const act = await me.reach({ verb: 'style', spot: { kind: 'stage', part: key }, text: `${target} 모양 바꾸기` });
    me.do({ type: 'style', target: key, patch: given({ font, weight, size, color, y, box: box === undefined ? undefined : box.on === false ? null : given({ color: box.color, alpha: box.opacity, radius: box.radius }), stroke: stroke === undefined ? undefined : stroke.on === false ? null : given({ color: stroke.color, width: stroke.width }), anim: anim === undefined ? undefined : none(anim), lines }) }, `${target} 모양 바꾸기`, act);
    await me.rest();
    return { text: `${target}: ${JSON.stringify(this.p.styles[key])}`, label: `${target}의 모양을 바꿨습니다` };
  },

  async set_title({ lines = [], start, end: stop }, me) {
    const full = start === undefined && stop === undefined;
    const at = full ? 0 : this.F(start ?? 0);
    const to = full ? Math.max(1, total(this.p)) : this.F(stop ?? total(this.p) / this.p.fps);
    const act = await me.reach({ verb: 'write', spot: { kind: 'stage', part: 'title', at }, also: { kind: 'span', lane: 'title', at, to }, text: `제목: ${short(lines[0]?.text, 14)}`, typed: lines.map((line) => line.text).join('\n') });
    const { ids } = me.do({ type: 'add', items: [{ lane: 'title', at, len: Math.max(1, to - at), full, lines }] }, '제목 달기', act);
    await me.rest();
    return { text: `${ids[0]} 제목을 달았다.`, label: `제목을 "${lines.map((line) => line.text).join(' / ')}"(으)로 달았습니다`, ids };
  },

  async add_graphic({ graphics = [] }, me) {
    const made = [];
    for (const raw of graphics) {
      const at = this.F(raw.start);
      const len = Math.max(1, this.F(raw.end) - at);
      if (raw.kind === 'image') this.media(raw.media);
      const { win } = this.p;
      const size = raw.size ?? null;
      let rect = null;
      if (raw.x !== undefined && raw.y !== undefined) {
        const w = raw.w ?? (raw.kind === 'text' ? win.w * 0.9 : raw.kind === 'image' ? 360 : 200);
        const h = raw.h ?? (raw.kind === 'text' ? (size ?? 80) * 1.4 : raw.kind === 'image' ? 360 : 200);
        const middle = raw.kind === 'text' && raw.w === undefined; // 글씨에 폭을 주지 않으면 그 점을 가운데로 본다
        rect = { x: middle ? raw.x - w / 2 : raw.x, y: middle ? raw.y - h / 2 : raw.y, w, h, r: raw.kind === 'image' ? 0 : 10 };
      }
      const act = await me.reach({ verb: 'draw', spot: { kind: 'stage', at, rect }, also: { kind: 'span', lane: 'graphic', at, to: at + len }, text: { box: '네모 치기', circle: '동그라미 치기', arrow: '화살표 그리기', line: '선 긋기', text: `글씨: ${short(raw.text, 10)}`, image: '사진 얹기', dim: '화면 어둡게', screen: `글씨 화면: ${short(raw.text, 10)}`, mosaic: '가리기' }[raw.kind] ?? '그리기' });
      const { ids } = me.do({ type: 'add', items: [given({ lane: 'graphic', kind: raw.kind, at, len, rect, to: raw.to_x === undefined ? undefined : { x: raw.to_x, y: raw.to_y ?? raw.y }, text: raw.text, size, color: raw.color ?? (raw.kind === 'text' || raw.kind === 'screen' ? '#FFFFFF' : undefined), width: raw.width, dim: raw.dim, media: raw.media, alpha: raw.opacity ?? (raw.kind === 'dim' ? 0.55 : undefined), anim: raw.anim === undefined ? undefined : none(raw.anim) })] }, '그래픽 얹기', act);
      made.push(ids[0]);
    }
    await me.rest();
    return { text: `얹었다: ${made.join(', ')}. look_cut으로 자리를 확인하라.`, label: `그래픽 ${made.length}개를 얹었습니다`, ids: made };
  },

  async find_sound({ query = '' }, me) {
    await me.reach({ verb: 'search', spot: { kind: 'panel', name: 'sounds' }, text: query ? `소리 찾기: ${short(query, 12)}` : '효과음 서랍 열어 보기' });
    const list = this.sounds.find(query).slice(0, query ? 30 : 140);
    return { text: list.length ? list.map((sound) => `${sound.name}${sound.seconds ? ` (${sound.seconds}초)` : ''}: ${sound.about}`).join('\n') : `"${query}"에 맞는 소리가 없다. query를 비우고 불러서 전체를 보라.` };
  },

  async add_sound({ sounds: raws = [] }, me) {
    const made = [];
    const names = [];
    for (const raw of raws) {
      let lane = LANE[raw.lane] ?? 'sfx';
      let media;
      let level;
      if (raw.name && !raw.media) {
        const found = await this.sounds.take(raw.name);
        if (!found) throw new OpError(`"${raw.name}"은(는) 서랍에 없다. find_sound로 이름을 확인하라.`);
        media = this.studio.bringSound(found);
        level = Math.min(0, found.db + 4);
      } else {
        media = this.media(raw.media);
        if (!raw.lane) lane = media.dur > 20 ? 'music' : 'voice';
        level = lane === 'music' ? -13 : 0;
      }
      const from = Math.max(0, Number(raw.from) || 0);
      const to = Math.min(media.dur, Number(raw.to) || media.dur);
      const at = raw.whole ? 0 : Math.max(0, Number(raw.at) * this.p.fps);
      const len = raw.whole ? Math.max(1, total(this.p)) : Math.max(1, (to - from) * this.p.fps);
      const act = await me.reach({ verb: 'sound', spot: { kind: 'span', lane, at, to: at + len }, text: `${LANES[lane].name}: ${short(media.lib ?? media.name, 12)}` });
      const { ids } = me.do({ type: 'add', items: [given({ lane, media: media.id, at, len, in: from, volume: raw.volume ?? level, full: lane === 'music' ? raw.whole === true : undefined, fadeIn: raw.fade_in === undefined ? undefined : this.F(raw.fade_in), fadeOut: raw.fade_out === undefined ? undefined : this.F(raw.fade_out) })] }, '소리 놓기', act);
      made.push(ids[0]);
      names.push(media.lib ?? media.name);
    }
    await me.rest();
    return { text: made.map((id) => { const item = this.p.items[id]; return `${id} ${this.S(item.at)}~${this.S(end(item))} ${this.p.media[item.media].name} ${item.volume}dB`; }).join('\n'), label: `소리를 놓았습니다: ${[...new Set(names)].slice(0, 5).join(', ')}${new Set(names).size > 5 ? ' 등' : ''}`, ids: made };
  },

  async adjust({ edits = [] }, me) {
    for (const raw of edits) {
      const item = this.item(raw.id, ['voice', 'sfx', 'music', 'graphic', 'over', 'title']);
      const act = await me.reach({ verb: raw.volume !== undefined ? 'volume' : raw.start !== undefined ? 'move' : 'touch', spot: { kind: 'item', id: item.id }, ...(raw.start !== undefined ? { to: { kind: 'time', lane: item.lane, at: Number(raw.start) * this.p.fps } } : {}), text: `${item.id} ${raw.volume !== undefined ? `${raw.volume}dB로` : raw.start !== undefined ? '옮기기' : '손보기'}` });
      const moved = raw.x !== undefined || raw.y !== undefined || raw.w !== undefined || raw.h !== undefined;
      const base = item.rect ?? item.box ?? { ...this.p.win };
      const spot = moved ? { ...base, ...given({ x: raw.x, y: raw.y, w: raw.w, h: raw.h }) } : undefined;
      const patch = given({ volume: raw.volume, speed: raw.speed, fadeIn: raw.fade_in === undefined ? undefined : this.F(raw.fade_in), fadeOut: raw.fade_out === undefined ? undefined : this.F(raw.fade_out), color: raw.color, text: raw.text, size: raw.size, alpha: raw.opacity, ...(item.lane === 'over' ? { box: spot } : { rect: spot }) });
      if (Object.keys(patch).length) me.do({ type: 'set', id: item.id, patch }, '손보기', act);
      if (raw.start !== undefined || raw.end !== undefined) {
        const at = raw.start === undefined ? item.at : Number(raw.start) * this.p.fps;
        me.do({ type: 'place', id: item.id, at, len: raw.end === undefined ? item.len : Number(raw.end) * this.p.fps - at }, '손보기', act);
      }
    }
    await me.rest();
    return { text: '고쳤다.', label: `${edits.map((raw) => raw.id).slice(0, 4).join(', ')}${edits.length > 4 ? ' 등' : ''}을(를) 손봤습니다`, ids: edits.map((raw) => raw.id) };
  },

  async remove({ ids = [], why }, me) {
    const items = ids.map((id) => this.item(id));
    const act = await me.reach({ verb: 'erase', spot: { kind: 'items', ids }, text: `${ids.slice(0, 3).join(', ')}${ids.length > 3 ? ' 등' : ''} 지우기` });
    const { gone } = me.do({ type: 'remove', ids }, '지우기', act);
    await me.rest();
    const more = gone.filter((id) => !ids.includes(id));
    return { text: `지웠다: ${ids.join(', ')}.${more.length ? ` 함께 지워진 것: ${more.join(', ')}.` : ''} 전체 ${this.S(total(this.p))}초.`, label: `${items.length === 1 ? `${LANES[items[0].lane].name} ${ids[0]}${items[0].text ? ` "${short(items[0].text, 12)}"` : ''}` : `${ids.length}개`}를 지웠습니다${why ? ` (${short(why, 20)})` : ''}`, at: items[0]?.at };
  },

  async set_frame({ frame, video_area: win, background: bg, follow: link, music_down: duck, loudness: loud }, me) {
    const act = await me.reach({ verb: 'style', spot: { kind: 'stage' }, text: frame ? `화면 틀: ${FRAMES[frame]?.name ?? frame}` : '전체 설정 바꾸기' });
    if (frame && frame !== this.p.frame) me.do({ type: 'frame', frame }, '화면 틀 바꾸기', act);
    const patch = given({ win, bg, link, duck, loud });
    if (Object.keys(patch).length) me.do({ type: 'project', patch }, '전체 설정 바꾸기', act);
    await me.rest();
    return { text: `화면 틀 ${this.p.frame}, 영상 자리 ${JSON.stringify(this.p.win)}, 함께 움직이기 ${this.p.link ? '켜짐' : '꺼짐'}, 음악 줄이기 ${this.p.duck}dB, 소리 ${this.p.loud} LUFS`, label: frame ? `화면 틀을 "${FRAMES[frame].name}"(으)로 바꿨습니다` : '전체 설정을 바꿨습니다' };
  },

  async check(input, me) {
    const { p } = this;
    await me.reach({ verb: 'check', spot: { kind: 'lanes' }, text: '계산으로 문제 찾기' });
    const found = inspect(p, this.studio.speech());
    const levels = await this.levels(this.eyes.shelf);
    const middle = levels.map((one) => one.db).sort((a, b) => a - b)[Math.floor(levels.length / 2)];
    for (const one of levels) if (Math.abs(one.db - middle) > 7) found.push({ level: 'warn', at: one.at, ids: [one.id], text: `${one.id}의 말소리가 다른 조각보다 ${Math.abs(one.db - middle).toFixed(0)}dB ${one.db < middle ? '작습니다' : '큽니다'}.` });
    found.sort((a, b) => a.at - b.at);
    this.push('issues', { by: me.by, list: found.slice(0, 40) });
    const clips = mainOf(p);
    const caps = onLane(p, 'caption');
    const whole = total(p);
    const covered = caps.reduce((sum, cap) => sum + cap.len, 0);
    const numbers = `길이 ${this.S(whole)}초, 화면 ${clips.length}조각(평균 ${clips.length ? this.S(whole / clips.length) : 0}초), 자막 ${caps.length}장(화면의 ${whole ? Math.round((covered / whole) * 100) : 0}%), 첫 자막 ${caps.length ? this.S(caps[0].at) : '-'}초, 마지막 말 뒤 ${this.S(Math.max(0, whole - (this.studio.speech().at(-1)?.to ?? whole)))}초`;
    const bad = found.filter((one) => one.level === 'bad').length;
    return { text: `${numbers}\n${found.length ? found.map((one) => `${one.level === 'bad' ? '[고칠 것]' : '[볼 것]'} ${this.S(one.at)}초 ${one.text}`).join('\n') : '계산으로 찾은 문제가 없다.'}`, label: found.length ? `문제 ${found.length}곳을 찾았습니다${bad ? ` (꼭 고칠 것 ${bad})` : ''}` : '계산으로 찾은 문제가 없습니다' };
  },

  async undo_last(input, me) {
    await me.reach({ verb: 'undo', spot: { kind: 'lanes' }, text: '한 걸음 되돌리기' });
    const last = this.studio.undo();
    return last ? { text: `"${last.label}"을(를) 되돌렸다. 전체 ${this.S(total(this.p))}초.`, label: `"${last.label}"을(를) 되돌렸습니다` } : { text: '되돌릴 것이 없다.' };
  },
};
export const HANDS = Object.keys(TOOLS);
export { clock };
