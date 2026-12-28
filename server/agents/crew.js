// 작업반. 총괄 하나와 담당 다섯이 저마다 다른 Claude Code로 돈다.
// 사람의 말을 전하고, 일을 나눠 맡기고, 누가 지금 무엇을 하는지 화면에 알린다.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { mainOf, total } from '../../shared/project.js';
import { peekJson } from '../../shared/peek.js';
import { readJson, writeJson } from '../store.js';
import { Claude, argsFor } from './claude.js';
import { toolsFor } from './tools.js';
import { CREW, ROLES, briefing, roleOf, withView } from './words.js';

/** 도구에 넘길 내용을 적는 동안 보여 줄 말. 손이 움직이기 시작하면 어디를 만지는지로 바뀐다 */
const DOING = {
  see_timeline: '타임라인 보는 중', read_words: '대본 읽는 중', skim_source: '원본 훑어보는 중', look_source: '원본에서 볼 곳 고르는 중', look_cut: '편집본에서 볼 곳 고르는 중',
  add_clips: '쓸 장면 고르는 중', trim_clip: '다듬을 자리 재는 중', split_clip: '나눌 자리 재는 중', cut_out: '들어낼 곳 정하는 중', move_clip: '순서 바꾸는 중', swap_clip: '바꿀 장면 고르는 중', frame_clip: '화면 잡는 중', set_clip: '빠르기와 소리 맞추는 중', add_overlay: '덧화면 얹는 중',
  add_captions: '자막 쓰는 중', captions_from_speech: '말에 맞춰 자막 다는 중', edit_captions: '자막 고쳐 쓰는 중', set_people: '자막 색 정하는 중', set_style: '글씨 모양 바꾸는 중', set_title: '제목 쓰는 중',
  add_graphic: '그릴 것 정하는 중', find_sound: '소리 찾는 중', add_sound: '소리 고르는 중', adjust: '손볼 것 정하는 중', remove: '지울 것 고르는 중', set_frame: '화면 틀 정하는 중', check: '문제 찾는 중', undo_last: '되돌리는 중',
  assign: '일 나누는 중', wait_for: '보고 기다리는 중', ask_person: '물어볼 말 적는 중', make_film: '완성본 만드는 중',
};
const PLANS = new Set(['add_captions', 'add_clips', 'set_title']);
const TEAM = ['assign', 'wait_for', 'ask_person', 'make_film'];
const SLEEP = 6 * 60000; // 이만큼 쉬면 프로그램을 끄고, 다시 부르면 이어서 켠다
const uuid = () => crypto.randomUUID();

/** 화면 줄의 모양. 다른 담당이 바꿨는지 알아볼 때 쓴다 */
const shape = (p) => mainOf(p).map((clip) => `${clip.id}:${clip.at}:${clip.len}`).join(',');

class Worker {
  constructor(crew, role) {
    Object.assign(this, { crew, role, state: 'off', doing: '', mind: null, token: crypto.randomBytes(24).toString('base64url'), usage: { read: 0, wrote: 0 } });
    this.tools = toolsFor(role);
    this.job = null; // 총괄이 맡긴 일 { text, entry }
    this.seenHands = Date.now();
    this.shape = '';
    this.halt = new AbortController();
    this.unheard = new Map();
    this.said = '';
  }

  show(state, doing = this.doing) {
    if (this.state === state && this.doing === doing) return;
    this.state = state;
    this.doing = doing;
    this.crew.push('crew', { role: this.role, state, doing, job: this.job?.text ?? '', usage: this.usage });
  }

  get busy() { return ['starting', 'thinking', 'working', 'waiting'].includes(this.state); }
}

export class Crew {
  /**
   * @param engine() 지금 쓸 Claude Code의 정보 { file, flags, login }
   * @param film({ name }) 완성본을 만드는 함수
   * @param url() 에이전트가 도구를 부르러 올 주소
   */
  constructor({ studio, hands, settings, push, dir, engine, film, url, env = {} }) {
    Object.assign(this, { studio, hands, settings, push, dir, engine, film, url, env });
    this.workers = Object.fromEntries(ROLES.map((role) => [role, new Worker(this, role)]));
    this.asks = new Map();
    this.bells = new Set(); // wait_for가 기다리는 종
    this.sessions = {};
    hands.onReach = (role, text) => { if (this.workers[role]) this.workers[role].doing = text; };
  }

  /** 껐다가 다시 켜도 앞의 이야기를 이어 갈 수 있게, 프로젝트와 담당마다 나눈 대화의 번호를 적어 둔다 */
  async load() {
    this.sessions = await readJson(path.join(this.dir, 'desk', 'sessions.json'), {});
  }

  remember() {
    const keep = Object.entries(this.sessions).slice(-300);
    writeJson(path.join(this.dir, 'desk', 'sessions.json'), Object.fromEntries(keep)).catch(() => {});
  }

  // 도구 창구 ------------------------------------------------------------------

  /** 표를 보고 누구인지 알아낸다 */
  find(authorization) {
    const worker = Object.values(this.workers).find((one) => authorization === `Bearer ${one.token}`);
    return worker ? { tools: worker.tools, call: (name, input, signal) => this.call(worker, name, input, signal) } : null;
  }

  async call(worker, name, input, signal) {
    if (!worker.tools.some((tool) => tool.name === name)) return { text: `${name}은(는) ${CREW[worker.role].name} 담당의 도구가 아니다.`, wrong: true };
    const both = AbortSignal.any([signal ?? new AbortController().signal, worker.halt.signal]);
    if (!PLANS.has(name)) this.ghost(worker, null); // 놓을 것을 점선으로 보여 준 도구는, 하나씩 놓는 동안 나머지 점선을 남겨 둔다
    try {
      let result;
      if (TEAM.includes(name)) result = await this[{ assign: 'assign', wait_for: 'waitFor', ask_person: 'askPerson', make_film: 'makeFilm' }[name]](worker, input ?? {}, both);
      else {
        worker.show('working', worker.doing);
        result = await this.hands.run(worker.role, name, input, both);
        if (name === 'see_timeline') worker.shape = shape(this.studio.project);
      }
      if (result.label) this.studio.tell({ kind: 'act', by: worker.role, tool: name, text: result.label, ids: result.ids ?? [], group: this.studio.past.at(-1)?.by === worker.role ? this.studio.past.at(-1).group : null, at: result.ids?.length ? this.studio.project.items[result.ids[0]]?.at ?? null : result.at ?? null });
      return { text: result.text + this.news(worker, name), images: result.images };
    } catch (error) {
      if (!error.constructor || !['OpError', 'MediaError'].includes(error.constructor.name)) this.onTrouble?.(error);
      return { text: `못 했다: ${error.message}${error.hint ? ` ${error.hint}` : ''}${this.news(worker, name)}`, wrong: true };
    } finally {
      this.ghost(worker, null);
    }
  }

  /** 도구의 답에 붙여 보낼 소식: 사람이 손으로 고친 것, 다른 담당이 바꾼 화면 줄 */
  news(worker, name) {
    const out = [];
    const mine = this.studio.hands.filter((one) => one.t > worker.seenHands);
    worker.seenHands = Date.now();
    if (mine.length) out.push(`[사람이 직접 고친 것] ${mine.slice(-8).map((one) => one.text).join(' / ')}`);
    const now = shape(this.studio.project);
    const own = ['add_clips', 'trim_clip', 'split_clip', 'cut_out', 'move_clip', 'swap_clip', 'set_clip', 'remove', 'see_timeline', 'undo_last'].includes(name);
    if (!own && worker.shape && worker.shape !== now) out.push('[그 사이 바뀐 것] 네가 타임라인을 본 뒤로 화면 줄이 바뀌었다. 시각을 쓰기 전에 see_timeline을 다시 보라.');
    if (own || out.length) worker.shape = now;
    return out.length ? `\n\n${out.join('\n')}` : '';
  }

  // 켜고 끄기 ------------------------------------------------------------------

  async wake(worker) {
    if (worker.mind && !worker.mind.over) return;
    const engine = this.engine();
    if (!engine?.file) throw Object.assign(new Error('Claude Code를 찾지 못했습니다.'), { hint: '설정에서 설치 방법을 보고 설치한 다음 다시 시켜 주세요.' });
    worker.show('starting', '자리에 앉는 중');
    worker.halt = new AbortController();
    const home = path.join(this.dir, 'desk');
    await fs.mkdir(home, { recursive: true });
    const config = path.join(home, `${worker.role}.json`);
    const system = path.join(home, `${worker.role}.md`);
    await writeJson(config, { mcpServers: { edit: { type: 'http', url: this.url(), headers: { Authorization: `Bearer ${worker.token}` } } } });
    await fs.writeFile(system, briefing(worker.role, { guide: this.settings.value.guide }));
    const { model, effort } = this.settings.value;
    const key = `${this.studio.project.id}/${worker.role}`;
    const resume = this.sessions[key] ?? '';
    worker.mind = new Claude({ file: engine.file, cwd: home, env: this.env, args: argsFor({ model, effort, config, system, tools: worker.tools.map((tool) => tool.name), resume, flags: engine.flags }), on: this.ears(worker, key, resume) });
    worker.seenHands = Date.now();
  }

  /** 에이전트가 켜지고, 생각하고, 말하고, 손을 움직일 때마다 할 일 */
  ears(worker, key, resume) {
    let last = 0;
    return {
      ready: ({ session }) => { if (this.sessions[key] !== session) { this.sessions[key] = session; this.remember(); } if (worker.state === 'starting') worker.show('thinking', '생각하는 중'); },
      think: (text) => {
        if (worker.stopping) return;
        const line = text.split(/(?<=[.!?。])\s|\n/).map((part) => part.replace(/[*#`]/g, '').trim()).filter(Boolean).at(-1);
        worker.show('thinking', line ? (line.length > 46 ? `${line.slice(0, 46)}…` : line) : '생각하는 중');
      },
      speak: (text, done) => {
        if (worker.stopping) return;
        if (worker.role === 'pd' || worker.direct) {
          this.push('speak', { by: worker.role, text, done });
          if (done) { worker.said = text; this.studio.tell({ kind: 'say', by: worker.role, text: text.trim() }); }
        } else if (!done) worker.show('thinking', text.replace(/\s+/g, ' ').trim().slice(-46));
      },
      draft: (name, text, done) => {
        if (worker.stopping || (done && !PLANS.has(name))) return;
        const now = Date.now();
        if (text && !done && now - last < 70) return;
        last = now;
        this.drafting(worker, name, text);
      },
      heard: (id) => { const entry = worker.unheard.get(id); if (entry) { worker.unheard.delete(id); this.studio.amend(entry, { state: 'heard' }); } },
      turn: (end) => this.finished(worker, end),
      gone: (why) => {
        const early = worker.state === 'starting' && resume;
        worker.mind = null;
        this.ghost(worker, null);
        this.halted(worker);
        if (early) { // 지난 대화를 이어 붙이지 못했다. 새로 시작해서 같은 말을 다시 전한다
          delete this.sessions[key];
          this.remember();
          const again = worker.last;
          if (again) this.deliver(worker, again.text, again).catch((error) => this.fell(worker, error.message, error.hint));
          return;
        }
        if (worker.busy) this.fell(worker, '에이전트가 갑자기 꺼졌습니다.', why.slice(0, 300)); else worker.show('off', '');
      },
    };
  }

  fell(worker, text, hint = '') {
    worker.show('error', text);
    this.studio.tell({ kind: 'note', by: worker.role, level: 'bad', text, hint });
    this.close(worker, { ok: false, text });
  }

  /** 도구에 넘길 내용을 적는 동안, 놓일 자리에 미리 흐리게 보여 준다 */
  drafting(worker, name, text) {
    const label = DOING[name] ?? '고칠 것 정하는 중';
    worker.show('working', label);
    const got = text ? peekJson(text) : null;
    if (!got) return;
    const fps = this.studio.project.fps;
    const F = (s) => Math.round(Number(s) * fps);
    if (name === 'add_captions' && got.captions?.length) this.ghost(worker, { lane: 'caption', list: got.captions.filter((cap) => Number.isFinite(cap?.start)).slice(-60).map((cap) => ({ at: F(cap.start), len: Math.max(8, F(cap.end ?? cap.start + 0.8) - F(cap.start)), text: String(cap.text ?? '') })) });
    if (name === 'set_title' && got.lines?.length) this.ghost(worker, { lane: 'title', list: [{ at: 0, len: Math.max(30, total(this.studio.project)), text: got.lines.map((line) => line?.text ?? '').join(' / ') }] });
    if (name === 'add_clips' && got.clips?.length) this.ghost(worker, { lane: 'main', list: got.clips.filter((clip) => Number.isFinite(clip?.from) && Number.isFinite(clip?.to)).slice(-40).map((clip) => ({ media: clip.media, from: clip.from, len: F(clip.to - clip.from), text: clip.why ?? '' })), after: got.after ?? null, before: got.before ?? null });
    if (name === 'assign' && got.task) worker.show('working', `${got.who ?? ''}에게: ${got.task.replace(/\s+/g, ' ').slice(0, 40)}`);
  }

  ghost(worker, what) {
    if (!what && !worker.ghosting) return;
    worker.ghosting = Boolean(what);
    this.push('ghost', { by: worker.role, ...(what ?? { list: [] }) });
  }

  /** 한 차례가 끝났다 */
  finished(worker, { ok, stopped, text, problem, usage }) {
    worker.usage = { read: worker.usage.read + usage.read, wrote: worker.usage.wrote + usage.wrote };
    this.ghost(worker, null);
    clearTimeout(worker.nap);
    worker.nap = setTimeout(() => { if (!worker.busy) { worker.mind?.close(); worker.mind = null; worker.show('off', ''); } }, SLEEP);
    worker.nap.unref();
    if (worker.stopping) { this.halted(worker); worker.show('idle', ''); this.close(worker, { ok: false, text: '사람이 멈췄다.' }); worker.direct = false; return; }
    if (worker.cutIn) { worker.cutIn = false; if (worker.unheard.size || !stopped) { worker.show('thinking', '새 지시를 읽는 중'); return; } } // 하던 것을 끊고 새 말을 들었다. 곧 다음 차례가 시작된다
    if (problem) { this.fell(worker, problem.text, problem.hint); return; }
    worker.show('idle', '');
    if (worker.role !== 'pd') this.close(worker, { ok: ok && !stopped, text: stopped ? '사람이 멈췄다.' : text });
    worker.direct = false;
  }

  /** 맡은 일을 마쳤다. 기다리는 총괄을 깨우거나, 총괄이 쉬고 있으면 보고를 보낸다 */
  close(worker, { ok, text }) {
    const { job } = worker;
    worker.job = null;
    if (job) {
      job.done = true;
      job.report = text.trim();
      job.ok = ok;
      this.studio.amend(job.entry, { state: ok ? 'done' : 'stopped', report: text.trim().slice(0, 1200), ended: Date.now() });
      const waiting = [...this.bells].some((bell) => bell.roles.includes(worker.role));
      if (!waiting && job.from === 'pd' && ok) this.deliver(this.workers.pd, `[${CREW[worker.role].name} 담당의 보고] ${text.trim()}`, { inner: true }).catch(() => {});
    }
    for (const bell of this.bells) bell.ring();
  }

  // 사람과 총괄의 말 --------------------------------------------------------------

  /**
   * 사람의 말을 전한다
   * @param options.to 받을 에이전트. 비우면 총괄
   * @param options.now 하던 동작을 끊고 바로
   * @param options.context 화면에서 고른 것 { ids, at, media, from, to }
   */
  async say(text, { to = 'pd', now = false, context = null } = {}) {
    const role = roleOf(to) ?? 'pd';
    const worker = this.workers[role];
    const ask = [...this.asks.values()].at(-1);
    const entry = this.studio.tell({ kind: 'me', to: role, text: text.trim(), state: 'sent', now, chips: this.chips(context) });
    if (ask && role === 'pd') { this.asks.delete(ask.id); ask.done(text.trim(), true); }
    if (role !== 'pd') { worker.direct = true; this.studio.note(`${CREW[role].name} 담당에게 직접 시킴: ${text.trim().slice(0, 80)}`); }
    try {
      await this.deliver(worker, withView(text, { project: this.studio.project, view: this.studio.view, context }), { entry, now });
    } catch (error) {
      this.studio.amend(entry, { state: 'failed' });
      this.fell(worker, error.message, error.hint);
    }
    return entry;
  }

  chips(context) {
    const p = this.studio.project;
    const out = [];
    for (const id of context?.ids ?? []) if (p.items[id]) out.push({ id, text: p.items[id].text?.slice(0, 14) || id });
    if (context?.media && p.media[context.media]) out.push({ id: context.media, text: p.media[context.media].name.slice(0, 14) });
    return out.slice(0, 6);
  }

  async deliver(worker, text, { entry = null, now = false, inner = false } = {}) {
    const id = uuid();
    if (worker.stopping) await Promise.race([worker.stopping.over, new Promise((resolve) => { setTimeout(resolve, 2500); })]); // 멈추는 중이면 다 멈춘 다음에 말을 건다
    this.halted(worker);
    if (entry) worker.unheard.set(id, entry);
    worker.last = { text, entry };
    const was = worker.busy;
    await this.wake(worker);
    if (now && was) {
      worker.cutIn = true;
      worker.halt.abort(); // 손이 움직이던 것도 그 자리에서 멈춘다
      worker.halt = new AbortController();
    }
    worker.mind.say(text, { id, now: now && was });
    if (!was) worker.show(worker.state === 'starting' ? 'starting' : 'thinking', '읽는 중');
    if (!inner) for (const bell of this.bells) if (worker.role === 'pd') bell.ring(true); // 기다리던 총괄이 새 말을 바로 듣게 한다
  }

  /** 멈춘다. role이 없으면 모두 */
  stop(role = null) {
    let count = 0;
    for (const worker of Object.values(this.workers)) {
      if ((role && worker.role !== role) || !worker.busy) continue;
      count += 1;
      if (worker.mind && worker.state === 'starting') { worker.mind.close(); worker.mind = null; this.close(worker, { ok: false, text: '사람이 멈췄다.' }); } // 아직 켜지는 중이면 그대로 끈다
      if (worker.mind) {
        let done;
        const over = new Promise((resolve) => { done = resolve; });
        worker.stopping = { over, done };
        worker.mind.interrupt();
      }
      worker.halt.abort(); // 손은 그 자리에서 멈춘다
      worker.halt = new AbortController();
      worker.cutIn = false;
      worker.show('idle', '');
      this.ghost(worker, null);
      this.push('speak', { by: worker.role, text: '', done: true });
    }
    for (const ask of this.asks.values()) ask.done('사람이 멈췄다.', true);
    this.asks.clear();
    for (const bell of this.bells) bell.ring(true);
    if (count) this.studio.tell({ kind: 'note', text: role ? `${CREW[role].name} 담당을 멈췄습니다` : '모두 멈췄습니다' });
    return count;
  }

  /** 멈추라는 말이 끝까지 전해졌다 */
  halted(worker) {
    worker.stopping?.done();
    worker.stopping = null;
  }

  // 총괄만 쓰는 도구 ----------------------------------------------------------------

  async assign(boss, { who, task }) {
    const role = roleOf(who);
    if (!role || role === 'pd') return { text: '맡길 담당을 컷, 자막, 소리, 그림, 검수 가운데서 고르라.' };
    if (!String(task ?? '').trim()) return { text: 'task에 할 일을 적어라.' };
    const worker = this.workers[role];
    const more = worker.busy && worker.job;
    this.push('act', { id: uuid(), by: 'pd', verb: 'assign', spot: { kind: 'crew', role }, text: `${CREW[role].name}에게 맡기기`, ms: 400 });
    const entry = this.studio.tell({ kind: 'task', by: 'pd', to: role, text: task.trim(), state: 'doing' });
    if (more) { this.studio.amend(worker.job.entry, { state: 'done', report: '새 지시로 이어짐' }); }
    worker.job = { text: task.trim(), entry, from: 'pd' };
    try {
      await this.deliver(worker, `${more ? '[총괄이 하던 일에 덧붙인 말]' : '[총괄이 맡긴 일]'}\n${task.trim()}\n\n끝나면 무엇을 했는지 두세 문장으로 보고하라.`, { inner: true });
    } catch (error) {
      this.studio.amend(entry, { state: 'stopped', report: error.message });
      worker.job = null;
      return { text: `맡기지 못했다: ${error.message}` };
    }
    return { text: `${CREW[role].name} 담당에게 ${more ? '전했다' : '맡겼다'}. 지금 일하는 담당: ${Object.values(this.workers).filter((one) => one.busy && one.role !== 'pd').map((one) => CREW[one.role].name).join(', ')}` };
  }

  async waitFor(boss, { who = [] }, signal) {
    const roles = (who.length ? who.map(roleOf).filter(Boolean) : ROLES).filter((role) => role !== 'pd' && this.workers[role].job);
    if (!roles.length) return { text: '지금 맡은 일을 하고 있는 담당이 없다.' };
    const jobs = roles.map((role) => [role, this.workers[role].job]);
    boss.show('waiting', `${roles.map((role) => CREW[role].name).join(', ')} 기다리는 중`);
    let called = false;
    while (jobs.some(([, job]) => !job.done) && !called && !signal.aborted) {
      await new Promise((resolve) => {
        const bell = { roles, ring: (person = false) => { called ||= person; this.bells.delete(bell); resolve(); } };
        this.bells.add(bell);
        signal.addEventListener('abort', () => bell.ring(true), { once: true });
      });
    }
    boss.show('thinking', '보고 읽는 중');
    const lines = jobs.map(([role, job]) => (job.done ? `[${CREW[role].name}] ${job.ok ? '' : '(끝내지 못함) '}${job.report || '끝났다.'}` : `[${CREW[role].name}] 아직 하는 중: ${this.workers[role].doing}`));
    if (called) lines.unshift('사람이 새로 말해서 먼저 돌아왔다. 이 답과 함께 온 사람의 말부터 처리하라. 담당들은 계속 일하고 있다.');
    return { text: lines.join('\n\n') };
  }

  async askPerson(boss, { question, options = [] }, signal) {
    const entry = this.studio.tell({ kind: 'ask', by: 'pd', text: String(question ?? ''), options: options.slice(0, 4).map(String), state: 'open' });
    boss.show('waiting', '답을 기다리는 중');
    this.push('call', { text: question });
    const answer = await new Promise((resolve) => {
      const done = (text, typed = false) => { this.studio.amend(entry, { state: 'done', answer: typed ? null : text }); resolve(typed ? '사람이 보기를 고르는 대신 말로 답했다. 이 답과 함께 온 말을 읽어라.' : `사람의 답: ${text}`); };
      this.asks.set(entry.id, { id: entry.id, done });
      signal.addEventListener('abort', () => { if (this.asks.delete(entry.id)) { this.studio.amend(entry, { state: 'done' }); resolve('답을 듣지 못했다.'); } }, { once: true });
    });
    boss.show('thinking', '답을 읽는 중');
    return { text: answer };
  }

  answer(id, text) {
    const ask = this.asks.get(id);
    if (!ask) return false;
    this.asks.delete(id);
    ask.done(String(text).slice(0, 500));
    return true;
  }

  async makeFilm(boss, { name }, signal) {
    boss.show('working', '완성본 만드는 중');
    const made = await this.film({ name, signal });
    return { text: `완성본을 만들었다: ${made.file} (${made.seconds.toFixed(1)}초, ${made.lufs?.toFixed(1) ?? '-'} LUFS)` };
  }

  // 상태 ---------------------------------------------------------------------

  list() {
    return ROLES.map((role) => { const worker = this.workers[role]; return { role, name: CREW[role].name, about: CREW[role].job, state: worker.state, doing: worker.doing, job: worker.job?.text ?? '', usage: worker.usage }; });
  }

  /** 프로젝트를 바꾸거나 설정을 바꾸면 모두 새로 앉힌다 */
  rest() {
    for (const worker of Object.values(this.workers)) {
      worker.halt.abort();
      worker.halt = new AbortController();
      clearTimeout(worker.nap);
      worker.mind?.close();
      worker.mind = null;
      worker.job = null;
      worker.unheard.clear();
      worker.cutIn = false;
      this.halted(worker);
      worker.show('off', '');
    }
    for (const ask of this.asks.values()) ask.done('프로젝트가 바뀌었다.', true);
    this.asks.clear();
    for (const bell of this.bells) bell.ring(true);
  }
}
