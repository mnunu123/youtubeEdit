// 부품을 이어 하나로 만든다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { plan, talking } from '../shared/sound.js';
import { FRAMES, total } from '../shared/project.js';
import { checkClaude } from './agents/claude.js';
import { Crew } from './agents/crew.js';
import { Hands } from './agents/hands.js';
import { Practice } from './agents/practice.js';
import { HttpError, Server } from './http.js';
import { Ear, modelDir } from './media/ear.js';
import { Eyes } from './media/eyes.js';
import { MediaError, findFfmpeg, kindOf } from './media/ffmpeg.js';
import { makeFilm } from './media/film.js';
import { Shelf } from './media/shelf.js';
import { ROOT, defaultOutputDir, safeName } from './paths.js';
import { killAll } from './proc.js';
import { makeRoutes } from './routes.js';
import { Sounds } from './sounds.js';
import { Settings, settled } from './store.js';
import { Studio } from './studio.js';

export const SAMPLE = path.join(ROOT, 'assets', 'sample', '국숫집 할머니 원본.mp4');

export class App {
  constructor({ dir, version = '', log = () => {}, onQuit = () => {}, env = {} }) {
    Object.assign(this, { dir, version, log, onQuit });
    this.settings = new Settings(path.join(dir, 'settings.json'));
    this.ear = new Ear({ dir: modelDir(dir) });
    const push = (type, data) => this.server?.push(type, data);
    this.push = push;
    this.shelf = new Shelf({ dir: path.join(dir, 'media'), ear: this.ear, tell: (id, news) => this.studio.gearUp(id, news) });
    this.studio = new Studio({ dir: path.join(dir, 'projects'), shelf: this.shelf, push });
    this.eyes = new Eyes({ shelf: this.shelf });
    this.sounds = new Sounds();
    const watching = () => this.server.streams.size > 0;
    this.hands = new Hands({ studio: this.studio, eyes: this.eyes, sounds: this.sounds, settings: this.settings, push, watching });
    this.crew = new Crew({ studio: this.studio, hands: this.hands, settings: this.settings, push, dir, engine: () => this.engine, film: (options) => this.film(options), url: () => `http://127.0.0.1:${this.server.port}/hands`, env });
    this.crew.onTrouble = (error) => log(`도구 오류: ${error.stack}`);
    this.practice = new Practice({ crew: this.crew, studio: this.studio, push });
    this.engine = { file: null, version: '', login: 'unknown', flags: null, models: [] };
    this.server = new Server({ routes: makeRoutes(this), desks: this.crew, files: (name, query) => this.files(name, query) });
    this.server.onTrouble = (error) => log(`오류: ${error.stack}`);
    this.filming = null;
  }

  async begin(port) {
    await fsp.mkdir(this.dir, { recursive: true });
    await this.settings.load();
    await this.sounds.load();
    await this.crew.load();
    if (this.settings.value.sfxDir) await this.sounds.scan(this.settings.value.sfxDir);
    const list = await this.studio.list();
    const last = list.find((item) => item.id === this.settings.value.last) ?? list[0];
    if (last) await this.studio.open(last.id).catch((error) => this.log(`마지막 프로젝트를 열지 못함: ${error.message}`));
    if (!this.studio.project) await this.studio.create({ name: '새 영상' });
    await this.server.listen(port);
    this.shelf.tidy().catch(() => {});
    this.checkEngine().catch(() => {});
  }

  async checkEngine() {
    this.engine = await checkClaude(this.settings.value.claudePath);
    this.push('engine', this.about());
    return this.about();
  }

  about() {
    const { file, version, login, models } = this.engine;
    return { found: Boolean(file), version, login, models, app: this.version, ffmpeg: Boolean(findFfmpeg()), win: process.platform === 'win32' };
  }

  async openProject(id) {
    this.crew.rest();
    this.practice.stop();
    this.shelf.gone.abort();
    this.shelf.gone = new AbortController();
    await this.studio.open(id);
    await this.settings.set({ last: id });
  }

  async createProject({ name, frame }) {
    this.crew.rest();
    this.practice.stop();
    const project = await this.studio.create({ name, frame: FRAMES[frame] ? frame : 'story' });
    await this.settings.set({ last: project.id });
    return project;
  }

  /** 연습용 샘플로 새 프로젝트를 연다 */
  async openSample() {
    await this.createProject({ name: '연습: 국숫집 할머니', frame: 'story' });
    const { made, wrong } = await this.studio.bring([SAMPLE], { by: 'app' });
    if (wrong.length) throw new MediaError(wrong[0].text);
    // 샘플의 받아쓰기는 함께 들어 있어서 모델을 받지 않아도 된다
    const words = JSON.parse(await fsp.readFile(path.join(path.dirname(SAMPLE), 'words.json'), 'utf8'));
    await this.shelf.saveWords(made[0], words);
    this.studio.gearUp(made[0].id, { words, hearing: null });
  }

  // 소리와 완성본 ------------------------------------------------------------------

  soundPlan() {
    const words = this.studio.words();
    return plan(this.studio.project, talking(this.studio.project, this.studio.speech(), words));
  }

  outputDir() {
    return this.settings.value.outputDir || defaultOutputDir();
  }

  async film({ name = '', quality = 'high', signal = null } = {}) {
    if (this.filming) throw new MediaError('이미 완성본을 만들고 있습니다.');
    const project = this.studio.project;
    if (!total(project)) throw new MediaError('타임라인이 비어 있습니다.', '화면 줄에 영상을 먼저 놓아 주세요.');
    const gone = new AbortController();
    this.filming = gone;
    const all = signal ? AbortSignal.any([signal, gone.signal]) : gone.signal;
    const folder = this.outputDir();
    const base = safeName(name || project.name);
    let file = path.join(folder, `${base}.mp4`);
    for (let n = 2; fs.existsSync(file); n += 1) file = path.join(folder, `${base} (${n}).mp4`);
    const entry = this.studio.tell({ kind: 'film', state: 'doing', step: 0, text: '완성본을 만드는 중', file: path.basename(file) });
    let last = 0;
    try {
      const made = await makeFilm({
        project, parts: this.soundPlan(), file, eyes: this.eyes, dir: path.join(this.dir, 'film', crypto.randomBytes(4).toString('hex')), quality, signal: all,
        onStep: (step, note) => { if (Date.now() - last > 250 || step === 1) { last = Date.now(); this.push('film', { id: entry.id, step, note }); } },
      });
      this.studio.amend(entry, { state: 'done', step: 1, path: made.file, seconds: made.seconds, lufs: made.lufs, text: '완성본을 만들었습니다' });
      return made;
    } catch (error) {
      this.studio.amend(entry, { state: 'failed', text: all.aborted ? '완성본 만들기를 멈췄습니다' : '완성본을 만들지 못했습니다', hint: all.aborted ? '' : `${error.message} ${error.hint ?? ''}`.trim() });
      if (!all.aborted) this.log(`완성본 오류: ${error.stack}`);
      throw error;
    } finally {
      this.filming = null;
      this.push('film', { id: entry.id, done: true });
    }
  }

  // 화면이 달라고 하는 파일 --------------------------------------------------------------

  async files(name, query) {
    const media = (id) => this.studio.project?.media[id] ?? (() => { throw new HttpError(404, '없는 재료입니다.'); })();
    let m;
    if ((m = /^\/media\/(m\d+)$/.exec(name))) {
      const one = media(m[1]);
      const file = one.kind === 'video' ? this.shelf.playable(one) : one.path;
      return file ? { file } : null;
    }
    if ((m = /^\/strip\/([\da-f]{20})\.jpg$/.exec(name))) return { file: path.join(this.shelf.dir, m[1], 'strip.jpg'), keep: true };
    if ((m = /^\/peaks\/(m\d+)$/.exec(name))) {
      const one = media(m[1]);
      if (one.lib) { const { data } = await this.libPeaks(one); return { data, type: 'application/octet-stream', keep: true }; }
      return { file: this.shelf.file(one, 'peaks.bin'), type: 'application/octet-stream' };
    }
    if ((m = /^\/words\/(m\d+)$/.exec(name))) return { data: Buffer.from(JSON.stringify(await this.shelf.words(media(m[1])) ?? { words: [], lines: [] })), type: 'application/json; charset=utf-8' };
    if ((m = /^\/sound\/(m\d+)$/.exec(name))) {
      const one = media(m[1]);
      const from = Math.max(0, Number(query.get('from')) || 0);
      const to = Math.min(one.dur || 1e6, Number(query.get('to')) || from + 1);
      const speed = Math.min(10, Math.max(0.1, Number(query.get('speed')) || 1));
      if (to - from > 900) throw new HttpError(400, '한 번에 너무 긴 소리입니다.');
      return { file: (await this.shelf.sound(one, from, to, speed)).file, type: 'audio/flac' };
    }
    if ((m = /^\/hear\/(.{1,200})$/.exec(name))) { const found = this.sounds.peek(m[1]); return found ? { file: found } : null; }
    if ((m = /^\/look\/([\da-f]{10})\.jpg$/.exec(name))) { const data = this.hands.pictures.get(m[1]); return data ? { data, type: 'image/jpeg', keep: true } : null; }
    if ((m = /^\/film\/([\da-f]{10})$/.exec(name))) { const entry = this.studio.feed.find((one) => one.id === m[1] && one.kind === 'film' && one.path); return entry ? { file: entry.path } : null; }
    if ((m = /^\/cover\/([\w-]{4,60})\.jpg$/.exec(name))) { // 프로젝트 목록의 작은 그림
      const about = (await this.studio.list()).find((one) => one.id === m[1]);
      if (!about?.cover?.key) return null;
      const data = await this.shelf.still(about.cover.key, about.cover.at);
      return data ? { data, type: 'image/jpeg', keep: true } : null;
    }
    return null;
  }

  async libPeaks(media) {
    const { peaksOf } = await import('./media/shelf.js');
    const { grab } = await import('./media/ffmpeg.js');
    const raw = await grab(['-i', media.path, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], '소리를 읽는');
    return { data: peaksOf(new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - (raw.length % 4)))) };
  }

  /** 끌어다 놓은 파일을 받는다. 브라우저는 원래 자리를 알려 주지 않아서 자료 폴더에 베껴 둔다 */
  async receive(name, stream) {
    if (!kindOf(name)) throw new MediaError(`${name}은(는) 다룰 수 없는 종류의 파일입니다.`, '영상, 사진, 소리 파일을 넣어 주세요.');
    const folder = path.join(this.dir, 'incoming', crypto.randomBytes(5).toString('hex'));
    await fsp.mkdir(folder, { recursive: true });
    const ending = path.extname(name);
    const file = path.join(folder, `${safeName(path.basename(name, ending))}${ending}`);
    const out = fs.createWriteStream(file);
    for await (const chunk of stream) if (!out.write(chunk)) await new Promise((resolve) => { out.once('drain', resolve); });
    await new Promise((resolve, reject) => { out.end((error) => (error ? reject(error) : resolve())); });
    return this.studio.bring([file]);
  }

  async getEar() {
    if (this.earing) return;
    this.earing = true;
    let last = 0;
    try {
      await this.ear.download({ onStep: (step) => { if (step - last > 0.01 || step === 1) { last = step; this.push('ear', { step }); } } });
      this.push('ear', { step: 1, done: true });
      for (const media of Object.values(this.studio.project.media)) this.shelf.prepare(media, { proxy: false });
    } catch (error) {
      this.push('ear', { step: null, error: error.message });
      throw error;
    } finally {
      this.earing = false;
    }
  }

  /** 창이 없어도 아직 꺼지면 안 되는가 */
  busy() {
    return Boolean(this.filming || this.earing) || Object.values(this.crew.workers).some((worker) => worker.busy && worker.role !== 'pd') || ['starting', 'thinking', 'working'].includes(this.crew.workers.pd.state);
  }

  async close() {
    this.crew.rest();
    this.practice.stop();
    this.filming?.abort();
    this.shelf.close();
    await this.studio.save().catch(() => {});
    await settled();
    await this.server.close();
    killAll();
  }
}
