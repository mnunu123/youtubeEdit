// 편집실. 지금 열린 프로젝트의 진짜 모습은 여기에 하나만 있다.
// 사람이 만지든 에이전트가 만지든 모두 do()를 지나고, 바뀐 것은 곧바로 화면으로 간다.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { apply } from '../shared/ops.js';
import { FRAMES, mainOf, newProject, spoken, total } from '../shared/project.js';
import { readJson, writeJson } from './store.js';

const KEEP = 400; // 되돌릴 수 있는 연산 수
const FEED = 1200; // 남겨 두는 기록 수
const id = () => crypto.randomBytes(5).toString('hex');

export class Studio {
  /**
   * @param dir 프로젝트를 두는 폴더
   * @param shelf 재료를 준비하는 곳
   * @param push(종류, 내용) 화면에 소식을 보내는 함수
   */
  constructor({ dir, shelf, push = () => {} }) {
    this.dir = dir;
    this.shelf = shelf;
    this.push = push;
    this.project = null;
    this.rev = 0;
    this.past = [];
    this.future = [];
    this.feed = [];
    this.view = { at: 0, ids: [], playing: false }; // 사람이 지금 보고 있는 곳
    this.hands = []; // 사람이 직접 고친 일. 다음에 에이전트가 볼 때 알려 준다
    this.keys = []; // 화면이 보낸 편집의 열쇠. 화면은 이것으로 자기 편집이 들어갔는지 안다
    this.gear = new Map(); // 재료마다의 준비 상태 { strip, peaks, words, hearing, proxy, step, note }
  }

  file(name, project = this.project.id) {
    return path.join(this.dir, project, name);
  }

  async list() {
    const names = await fs.readdir(this.dir).catch(() => []);
    const all = await Promise.all(names.map((name) => readJson(path.join(this.dir, name, 'about.json'))));
    return all.filter(Boolean).sort((a, b) => b.changed - a.changed);
  }

  async create({ name, frame, now = Date.now() } = {}) {
    const project = newProject({ id: `${new Date(now).toISOString().slice(0, 10).replaceAll('-', '')}-${id()}`, name: name || '새 영상', frame, now });
    await fs.mkdir(path.join(this.dir, project.id), { recursive: true });
    await writeJson(path.join(this.dir, project.id, 'project.json'), project);
    await this.open(project.id);
    this.saveSoon();
    return project;
  }

  async open(key) {
    if (!/^[\w-]{4,60}$/.test(key)) throw new Error('없는 프로젝트입니다.');
    await this.save();
    const project = await readJson(path.join(this.dir, key, 'project.json'));
    if (!project) throw new Error('프로젝트를 찾지 못했습니다.');
    this.project = project;
    this.rev += 1;
    this.past = [];
    this.future = [];
    this.hands = [];
    this.gear.clear();
    this.view = { at: 0, ids: [], playing: false };
    this.feed = await readJson(path.join(this.dir, key, 'feed.json'), []);
    for (const media of Object.values(project.media)) this.shelf.prepare(media);
    this.push('project', { id: project.id });
    return project;
  }

  async remove(key) {
    if (!/^[\w-]{4,60}$/.test(key) || key === this.project?.id) throw new Error('지금 열려 있는 프로젝트는 지울 수 없습니다.');
    await fs.rm(path.join(this.dir, key), { recursive: true, force: true });
  }

  /** 화면이 처음 열릴 때 필요한 모든 것 */
  whole() {
    return { rev: this.rev, keys: this.keys, project: this.project, feed: this.feed.slice(-500), gear: Object.fromEntries([...this.gear].map(([key, value]) => [key, { ...value, words: undefined, hasWords: Boolean(value.words) }])), undo: this.past.length, redo: this.future.length };
  }

  /** 재료 준비가 나아갈 때마다 불린다 */
  gearUp(key, news) {
    const now = { ...this.gear.get(key), ...news };
    this.gear.set(key, now);
    const { words, ...rest } = news;
    this.push('gear', { id: key, ...rest, ...(words ? { hasWords: true } : {}) });
  }

  words() {
    return Object.fromEntries([...this.gear].filter(([, gear]) => gear.words).map(([key, gear]) => [key, gear.words.words]));
  }

  speech() {
    return spoken(this.project, this.words());
  }

  // 고치기 -------------------------------------------------------------------

  /**
   * @param op shared/ops.js의 연산
   * @param by 누가: 'me' 또는 에이전트의 이름
   * @param group 한 번에 되돌릴 묶음
   * @param label 사람이 읽는 한 줄
   * @param key 화면이 먼저 해 보고 보낸 편집의 열쇠
   */
  do(op, { by = 'me', group = id(), label = '', act = null, quiet = false, key } = {}) {
    const before = this.project;
    const full = by === 'me' ? op : { ...op, by };
    const { project, ...note } = apply(before, full);
    this.project = project;
    this.rev += 1;
    if (!quiet && !op.type.startsWith('media.')) {
      this.past.push({ group, by, label, before });
      if (this.past.length > KEEP) this.past.shift();
      this.future = [];
    }
    if (by === 'me' && !quiet) this.note(label || op.type);
    if (key) { this.keys.push(key); if (this.keys.length > 200) this.keys.shift(); }
    this.push('op', { rev: this.rev, op: full, by, act, group, key, undo: this.past.length, redo: this.future.length });
    this.saveSoon();
    return note;
  }

  note(text) {
    this.hands.push({ t: Date.now(), text });
    if (this.hands.length > 30) this.hands.shift();
  }

  /** 옛 모습으로 되돌린다. 그 뒤에 넣은 재료와 쓴 번호는 남겨 둔다 */
  restore(old, how) {
    const seq = { ...old.seq };
    for (const [key, value] of Object.entries(this.project.seq)) seq[key] = Math.max(seq[key] ?? 0, value);
    const project = { ...old, media: { ...old.media, ...this.project.media }, seq };
    this.project = project;
    this.rev += 1;
    this.push('op', { rev: this.rev, op: { type: 'restore', project }, by: 'me', how, undo: this.past.length, redo: this.future.length });
    this.saveSoon();
  }

  undo() {
    const last = this.past.at(-1);
    if (!last) return null;
    const after = this.project;
    let first = last;
    while (this.past.length && this.past.at(-1).group === last.group) first = this.past.pop();
    this.future.push({ ...first, after });
    this.restore(first.before, 'undo');
    this.note(`되돌리기: ${last.label || '마지막 편집'}`);
    return last;
  }

  redo() {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push({ group: next.group, by: next.by, label: next.label, before: this.project });
    this.restore(next.after, 'redo');
    this.note(`다시 하기: ${next.label || '편집'}`);
    return next;
  }

  /** 기록의 한 줄 앞으로 돌아간다. 이것도 되돌릴 수 있다 */
  back(group) {
    const spot = this.past.findIndex((step) => step.group === group);
    if (spot < 0) return null;
    const step = this.past[spot];
    this.past.push({ group: id(), by: 'me', label: `"${step.label}" 앞으로 돌아가기`, before: this.project });
    this.future = [];
    this.restore(step.before, 'back');
    this.note(`"${step.label}"을(를) 하기 전으로 돌아감`);
    return step;
  }

  canGoBack(group) {
    return this.past.some((step) => step.group === group);
  }

  // 기록 ---------------------------------------------------------------------

  /** @param entry { kind: 'me' | 'say' | 'act' | 'task' | 'ask' | 'note' | 'film', by?, text, ... } */
  tell(entry) {
    const made = { id: id(), t: Date.now(), ...entry };
    this.feed.push(made);
    if (this.feed.length > FEED) this.feed.splice(0, this.feed.length - FEED);
    this.push('feed', made);
    this.saveSoon();
    return made;
  }

  amend(entry, patch) {
    Object.assign(entry, patch);
    this.push('feed', entry);
    this.saveSoon();
  }

  // 재료 ---------------------------------------------------------------------

  async bring(files, { by = 'me' } = {}) {
    const made = [];
    const wrong = [];
    for (const file of files) {
      try {
        const same = Object.values(this.project.media).find((media) => media.path === file);
        if (same) { made.push(same); continue; }
        const media = await this.shelf.take(file, `m${(this.project.seq.m ?? 0) + 1}`);
        this.do({ type: 'media.add', media }, { by, quiet: true });
        this.shelf.prepare(media);
        made.push(media);
        if (by === 'me') this.note(`재료 ${media.id}(${media.name})를 넣음`);
      } catch (error) {
        wrong.push({ name: path.basename(file), text: error.message, hint: error.hint ?? '' });
      }
    }
    return { made, wrong };
  }

  /** 프로그램에 들어 있는 효과음을 재료로 올린다. 같은 소리는 한 번만 올린다 */
  bringSound(sound) {
    const same = Object.values(this.project.media).find((media) => media.lib === sound.name && media.path === sound.path);
    if (same) return same;
    const media = { id: `m${(this.project.seq.m ?? 0) + 1}`, kind: 'audio', name: sound.name, path: sound.path, key: `lib-${sound.file}`, dur: sound.seconds, w: 0, h: 0, fps: 0, hasAudio: true, lib: sound.name };
    this.do({ type: 'media.add', media }, { quiet: true });
    return media;
  }

  // 저장 ---------------------------------------------------------------------

  saveSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save().catch(() => {}), 400);
    this.timer.unref?.();
  }

  async save() {
    clearTimeout(this.timer);
    if (!this.project) return;
    const { project } = this;
    const first = mainOf(project).find((clip) => clip.media);
    const about = { id: project.id, name: project.name, frame: project.frame, changed: Date.now(), made: project.made, seconds: total(project) / project.fps, clips: mainOf(project).length, cover: first ? { key: project.media[first.media]?.key, at: first.in } : null };
    await Promise.all([writeJson(this.file('project.json', project.id), project), writeJson(this.file('feed.json', project.id), this.feed), writeJson(this.file('about.json', project.id), about)]);
  }
}
export { FRAMES, id as newKey };
