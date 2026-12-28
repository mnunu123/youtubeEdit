// 화면이 부르는 동작 목록.
import { OP_NAMES } from '../shared/ops.js';
import { describe } from '../shared/describe.js';
import { HttpError } from './http.js';
import { canPick, openFile, openLogin, pickFiles, pickFolder, showInFolder } from './windows.js';

export const makeRoutes = (app) => {
  const { studio, crew } = app;
  return [
    ['GET', /^\/api\/state$/, async () => {
      const ear = { can: await app.ear.can(), ready: await app.ear.ready() };
      // 여기부터는 기다리지 않고 한 번에 담는다. 그래야 번호(seq)와 내용이 딱 맞는다
      return { seq: app.server.seq, ...studio.whole(), crew: crew.list(), settings: { ...app.settings.value, outputDirNow: app.outputDir() }, about: app.about(), sounds: app.sounds.all().map(({ name, about, seconds, own }) => ({ name, about, seconds, own })), ear, practice: app.practice.running };
    }],

    // 사람이 직접 만지는 편집
    ['POST', /^\/api\/do$/, ({ body: { op, label, group, key, project } }) => {
      if (project && project !== studio.project.id) throw new HttpError(409, '그 사이 다른 프로젝트가 열려서 이 편집은 하지 않았습니다.');
      if (!op || !OP_NAMES.includes(op.type) || op.type.startsWith('media.') || op.type === 'restore') throw new HttpError(400, '없는 편집입니다.');
      return studio.do(op, { by: 'me', label: String(label ?? '') || describe(op, studio.project), group: /^[\w-]{4,40}$/.test(group ?? '') ? group : undefined, key: /^[\w-]{4,40}$/.test(key ?? '') ? key : undefined });
    }],
    ['POST', /^\/api\/undo$/, () => ({ label: studio.undo()?.label ?? null })],
    ['POST', /^\/api\/redo$/, () => ({ label: studio.redo()?.label ?? null })],
    ['POST', /^\/api\/back$/, ({ body: { group } }) => { const step = studio.back(String(group)); if (!step) throw new HttpError(400, '너무 오래된 기록이라 그때로 돌아갈 수 없습니다.'); return { label: step.label }; }],
    ['POST', /^\/api\/view$/, ({ body: { at = 0, ids = [], playing = false } }) => { studio.view = { at: Number(at) || 0, ids: Array.isArray(ids) ? ids.map(String).slice(0, 40) : [], playing: Boolean(playing) }; return {}; }],

    // 에이전트
    ['POST', /^\/api\/say$/, async ({ body: { text, to, now, context } }) => { if (!String(text ?? '').trim()) throw new HttpError(400, '할 말이 비어 있습니다.'); app.practice.stop(); return { id: (await crew.say(String(text).slice(0, 8000), { to, now: Boolean(now), context })).id }; }],
    ['POST', /^\/api\/stop$/, ({ body: { role } }) => { app.practice.stop(); return { count: crew.stop(role ?? null) }; }],
    ['POST', /^\/api\/answer$/, ({ body: { id, text } }) => { if (!crew.answer(String(id), text)) throw new HttpError(400, '이미 지나간 물음입니다.'); return {}; }],
    ['POST', /^\/api\/practice$/, async () => { if (!app.practice.fits()) await app.openSample(); app.practice.begin().catch((error) => app.log(`시연 오류: ${error.stack}`)); return {}; }],

    // 재료
    ['POST', /^\/api\/pick$/, async () => (canPick ? studio.bring(await pickFiles()) : { made: [], wrong: [], cannot: true })],
    ['POST', /^\/api\/upload$/, ({ query, body }) => app.receive(String(query.get('name') ?? ''), body), { raw: true }],
    ['POST', /^\/api\/import$/, ({ body: { files = [] } }) => studio.bring(files.map(String).slice(0, 50))],
    ['DELETE', /^\/api\/media\/(m\d+)$/, ({ params: [id] }) => { const { gone } = studio.do({ type: 'media.remove', id }, { by: 'me', quiet: true }); return { gone }; }],
    ['POST', /^\/api\/ear$/, () => { app.getEar().catch((error) => app.log(`모델 받기 오류: ${error.message}`)); return {}; }],
    ['POST', /^\/api\/sound$/, async ({ body: { name } }) => { const sound = await app.sounds.take(String(name)); if (!sound) throw new HttpError(404, '없는 소리입니다.'); const media = studio.bringSound(sound); return { media, volume: Math.min(0, sound.db + 4) }; }],

    // 완성본
    ['POST', /^\/api\/film$/, ({ body: { name, quality } }) => { app.film({ name, quality: quality === 'fast' ? 'fast' : 'high' }).catch(() => {}); return {}; }],
    ['POST', /^\/api\/film\/stop$/, () => { app.filming?.abort(); return {}; }],
    ['POST', /^\/api\/show$/, ({ body: { id, open } }) => { const entry = studio.feed.find((one) => one.id === id && one.path); if (!entry) throw new HttpError(404, '파일을 찾지 못했습니다.'); (open ? openFile : showInFolder)(entry.path); return {}; }],

    // 프로젝트
    ['GET', /^\/api\/projects$/, async () => ({ list: await studio.list(), now: studio.project?.id })],
    ['POST', /^\/api\/projects$/, ({ body: { name, frame } }) => app.createProject({ name: String(name ?? '').slice(0, 80), frame }).then(({ id }) => ({ id }))],
    ['POST', /^\/api\/projects\/sample$/, () => app.openSample().then(() => ({}))],
    ['POST', /^\/api\/projects\/([\w-]+)\/open$/, ({ params: [id] }) => app.openProject(id).then(() => ({}))],
    ['DELETE', /^\/api\/projects\/([\w-]+)$/, ({ params: [id] }) => studio.remove(id).then(() => ({}))],

    // 설정
    ['POST', /^\/api\/settings$/, async ({ body }) => {
      const before = { ...app.settings.value };
      const now = await app.settings.set(body);
      if (['model', 'effort', 'guide', 'claudePath'].some((key) => before[key] !== now[key])) crew.rest();
      if (before.claudePath !== now.claudePath) app.checkEngine().catch(() => {});
      if (before.sfxDir !== now.sfxDir) { await app.sounds.scan(now.sfxDir); app.push('sounds', { list: app.sounds.all().map(({ name, about, seconds, own }) => ({ name, about, seconds, own })) }); }
      return { ...now, outputDirNow: app.outputDir() };
    }],
    ['POST', /^\/api\/folder$/, async ({ body: { which } }) => ({ path: await pickFolder(which === 'sfx' ? '효과음이 들어 있는 폴더를 고르세요' : '완성본을 저장할 폴더를 고르세요') })],
    ['POST', /^\/api\/engine$/, () => app.checkEngine()],
    ['POST', /^\/api\/login$/, () => ({ opened: app.engine.file ? openLogin(app.engine.file) : false })],
    ['POST', /^\/api\/quit$/, () => { setTimeout(() => app.onQuit(), 50); return {}; }],
  ];
};
