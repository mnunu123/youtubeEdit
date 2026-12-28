// 진짜 Claude Code에 물려 본다. AI 서버만 대역이라서 로그인도 사용량도 필요 없다.
//   node test/real.js [claude가 있는 자리]
// 말하면 총괄이 나눠 맡기고, 담당들이 진짜 도구로 편집하고, 도중에 한 말이 끼어드는지를 확인한다.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { App } from '../server/app.js';
import { mainOf, onLane } from '../shared/project.js';
import { startAiServer } from './fake/ai-server.js';

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
let count = 0;
let wrong = 0;
const ok = (yes, name, more = '') => { count += 1; if (!yes) wrong += 1; console.log(`${yes ? '통과' : '실패'}  ${name}${yes ? '' : `\n      ${String(more).slice(0, 900)}`}`); };
const until = async (test, ms = 30000, what = '') => { const end = Date.now() + ms; while (Date.now() < end) { const got = await test(); if (got) return got; await wait(40); } if (what) console.log(`      (기다리다 그만둠: ${what})`); return null; };

// 담당마다의 행동 ----------------------------------------------------------------
const plans = {
  pd: [], cut: [], words: [], sound: [], art: [], check: [],
};
const seen = {};
const ai = await startAiServer((ask) => {
  const n = seen[ask.role] ?? 0;
  seen[ask.role] = n + 1;
  const plan = plans[ask.role][n];
  const step = typeof plan === 'function' ? plan(ask) : plan;
  return step ?? { say: `${ask.role} 끝.` };
}, { gap: 16 });

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yte-real-'));
const home = path.join(dir, 'home');
await fs.mkdir(home, { recursive: true });
// 이 컴퓨터의 로그인 정보가 섞이지 않게, Claude Code에게는 빈 집과 가짜 열쇠를 준다
const env = { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, 'claude'), ANTHROPIC_API_KEY: 'not-a-real-key', ANTHROPIC_AUTH_TOKEN: undefined, ANTHROPIC_BASE_URL: ai.url };
for (const key of Object.keys(process.env)) if (/^(ANTHROPIC|CLAUDE)_/.test(key) && !(key in env)) env[key] = undefined;
const logs = [];
const app = new App({ dir: path.join(dir, 'data'), log: (text) => logs.push(text), env });
const news = [];
const push = app.server.push.bind(app.server);
app.server.push = (type, data) => { news.push({ t: Date.now(), type, data }); push(type, data); };
await app.settings.load();
await app.settings.set({ pace: 'fast', ...(process.argv[2] ? { claudePath: process.argv[2] } : {}) });
app.hands.watching = () => true; // 창이 열려 있을 때처럼 손이 눈에 보이게 움직인다
await app.begin(0);
await app.checkEngine();
console.log(`Claude Code ${app.engine.version} (${app.engine.file})`);
ok(app.engine.file, 'Claude Code를 찾는다');
await app.openSample();
await until(() => app.studio.gear.get('m1')?.words && app.studio.gear.get('m1')?.strip, 60000, '재료 준비');
const { studio, crew } = app;
const feed = (kind) => studio.feed.filter((entry) => entry.kind === kind);
const quiet = () => until(() => Object.values(crew.workers).every((worker) => !worker.busy), 60000, `모두 쉬기: ${Object.values(crew.workers).map((worker) => `${worker.role}=${worker.state}(${worker.doing})`).join(' ')}`);

// 1. 나눠 맡기고 편집하기 ----------------------------------------------------------
plans.pd.push(
  { think: '사람이 무엇을 바라는지 먼저 본다. 타임라인을 보고 나눠 맡기자.', tool: ['see_timeline', {}] },
  { say: '첫 말부터 잡겠습니다.', tool: ['assign', { who: '컷', task: '첫 장면 두 조각을 놓아라' }] },
  { tool: ['wait_for', { who: ['컷'] }] },
  { tool: ['assign', { who: '자막', task: '말에 맞춰 자막을 달아라' }] },
  { tool: ['assign', { who: '소리', task: '종이 소리 하나' }] },
  { tool: ['wait_for', {}] },
  { say: '다 만들었습니다.' },
);
plans.cut.push(
  { think: '낱말의 시각을 본다', tool: ['read_words', { media: 'm1', detail: 'words', from: 21, to: 50 }] },
  { tool: ['look_source', { media: 'm1', at: [22, 47.5] }] },
  { tool: ['add_clips', { clips: [{ media: 'm1', from: 47.05, to: 49.16, zoom: 1.2, why: '훅' }, { media: 'm1', from: 21.86, to: 23.86, x: 0.24, why: '국수 값' }] }] },
  { say: '두 조각을 놓았습니다.' },
);
plans.words.push({ tool: ['captions_from_speech', {}] }, { tool: ['set_title', { lines: [{ text: '국수 한 그릇' }, { text: '못 올리는 이유' }] }] }, { say: '자막과 제목을 달았습니다.' });
plans.sound.push({ tool: ['find_sound', { query: '종이' }] }, { tool: ['add_sound', { sounds: [{ name: '종이', at: 2.2 }] }] }, { say: '종이 소리를 놓았습니다.' });
await crew.say('이 원본으로 짧게 만들어 줘');
await until(() => feed('say').some((entry) => entry.text === '다 만들었습니다.'), 60000, '총괄의 마지막 말');
await quiet();
ok(mainOf(studio.project).length === 2, '컷 담당이 화면 두 조각을 놓았다', JSON.stringify(Object.keys(studio.project.items)));
ok(onLane(studio.project, 'caption').length >= 2 && onLane(studio.project, 'title').length === 1, '자막 담당이 자막과 제목을 달았다', JSON.stringify(onLane(studio.project, 'caption').map((cap) => cap.text)));
ok(onLane(studio.project, 'sfx').length === 1, '소리 담당이 효과음을 놓았다');
ok(feed('me')[0].state === 'heard', '보낸 말이 읽음으로 바뀐다', feed('me')[0].state);
ok(feed('task').length === 3 && feed('task').every((entry) => entry.state === 'done' && entry.report), '맡긴 일 셋이 보고와 함께 끝났다', JSON.stringify(feed('task')));
ok(feed('say').some((entry) => entry.text === '첫 말부터 잡겠습니다.'), '총괄이 한 말이 기록에 남는다', JSON.stringify(feed('say')));
const kinds = new Set(news.map((one) => one.type));
ok(['act', 'op', 'crew', 'ghost', 'peek', 'speak', 'feed'].every((type) => kinds.has(type)), '손놀림, 편집, 상태, 미리 적는 모습, 본 그림, 말이 모두 화면으로 간다', [...kinds].join(' '));
ok(news.some((one) => one.type === 'ghost' && one.data.lane === 'main' && one.data.list.length && !one.data.list[1]), '적는 도중의 내용이 한 조각씩 나타난다');
ok(news.some((one) => one.type === 'crew' && /낱말의 시각/.test(one.data.doing)), '생각하는 내용이 짧게 보인다', news.filter((one) => one.type === 'crew').map((one) => one.data.doing).slice(0, 20).join(' | '));
const ask = ai.asked.find((one) => one.role === 'cut');
ok(ask.tools.length > 5 && ask.tools.every((name) => name.startsWith('mcp__edit__')), '에이전트가 쓸 수 있는 것은 편집 도구뿐이다', ask.tools.join(' '));
ok(!ask.tools.includes('mcp__edit__assign') && ai.asked.find((one) => one.role === 'pd').tools.includes('mcp__edit__assign'), '일을 나누는 도구는 총괄에게만 있다');
ok(ai.asked.some((one) => one.role === 'cut' && one.images > 0), '본 그림이 AI에게도 간다');
ok(ask.model === 'claude-opus-5-6', '설정한 모델로 돈다', ask.model);
ok(new Set(news.filter((one) => one.type === 'act').map((one) => one.data.by)).size >= 4, '네 담당의 손이 모두 움직였다');

// 2. 일하는 도중에 말하기 ------------------------------------------------------------
seen.pd = 0; plans.pd.length = 0;
await app.settings.set({ pace: 'slow' });
const before = ai.asked.length;
let when = 0;
plans.pd.push(
  { tool: ['frame_clip', { clips: mainOf(studio.project).map((clip) => clip.id), zoom: 1.5 }] },
  (now) => { when = now.heard.length; return { tool: ['edit_captions', { edits: [{ id: onLane(studio.project, 'caption')[0].id, size: 96, color: '#FF5A4E' }] }] }; },
  { say: '첫 자막을 크게 하고 빨간색으로 바꿨습니다.' },
);
const editor = crew.say('화면을 당겨 줘');
await until(() => news.some((one) => one.type === 'act' && one.data.verb === 'frame'), 20000, '화면 당기기 시작');
await crew.say('첫 자막 더 크게, 빨간색으로', { context: { ids: [onLane(studio.project, 'caption')[0].id] } });
await editor;
await until(() => feed('say').some((entry) => /빨간색으로 바꿨/.test(entry.text)), 40000, '고쳤다는 말');
await quiet();
const second = ai.asked.slice(before).filter((one) => one.role === 'pd')[1];
ok(second?.heard.some((text) => text.includes('첫 자막 더 크게')), '도중에 한 말이 바로 다음 동작에서 전해진다', JSON.stringify(second?.heard?.slice(-2)));
ok(second?.heard.some((text) => text.includes('[지금 고른 것]')), '화면에서 고른 자막이 함께 전해진다');
const first = onLane(studio.project, 'caption')[0];
ok(first.size === 96 && first.color === '#FF5A4E', '그 말대로 자막이 바뀌었다', JSON.stringify(first));
ok(feed('me').at(-1).state === 'heard', '도중에 한 말도 읽음으로 바뀐다', feed('me').at(-1).state);

// 3. 하던 것을 끊고 바로 시키기 ----------------------------------------------------------
seen.pd = 0; plans.pd.length = 0;
plans.pd.push(
  { tool: ['add_captions', { captions: Array.from({ length: 8 }, (_, i) => ({ start: 0.2 + i * 0.45, end: 0.6 + i * 0.45, text: `긴 일 ${i}` })) }] },
  { tool: ['set_title', { lines: [{ text: '바로 바꾼 제목' }] }] },
  { say: '제목을 바꿨습니다.' },
);
await crew.say('자막을 여러 장 달아 줘');
await until(() => onLane(studio.project, 'caption').filter((cap) => /긴 일/.test(cap.text)).length >= 1, 20000, '긴 일 시작');
const t0 = Date.now();
await crew.say('그만하고 제목부터 바꿔', { now: true });
await until(() => onLane(studio.project, 'title').some((item) => item.lines[0].text === '바로 바꾼 제목'), 30000, '제목 바꾸기');
await quiet();
const made = onLane(studio.project, 'caption').filter((cap) => /긴 일/.test(cap.text)).length;
ok(made < 8, `하던 일이 그 자리에서 멈췄다 (8장 가운데 ${made}장)`);
ok(onLane(studio.project, 'title').some((item) => item.lines[0].text === '바로 바꾼 제목'), `새 지시를 바로 했다 (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
ok(crew.workers.pd.state === 'idle', '끝나고 쉰다', crew.workers.pd.state);

// 4. 멈춤 -------------------------------------------------------------------------
seen.pd = 0; plans.pd.length = 0;
plans.pd.push({ tool: ['frame_clip', { clips: mainOf(studio.project).map((clip) => clip.id), zoom: 2 }] }, { say: '이 말은 나오면 안 된다.' });
await crew.say('더 당겨 줘');
await until(() => news.filter((one) => one.type === 'act' && one.data.verb === 'frame').length >= 3, 20000, '당기기 시작');
crew.stop();
await wait(1500);
ok(crew.workers.pd.state === 'idle' && !feed('say').some((entry) => /나오면 안 된다/.test(entry.text)), '멈춤을 누르면 멈춘다', `${crew.workers.pd.state} ${feed('say').at(-1)?.text}`);
seen.pd = 0; plans.pd.length = 0;
plans.pd.push({ say: '네, 듣고 있습니다.' });
await crew.say('지금 들려?');
await until(() => feed('say').some((entry) => /듣고 있습니다/.test(entry.text)), 20000, '멈춘 뒤의 대답');
ok(feed('say').some((entry) => /듣고 있습니다/.test(entry.text)), '멈춘 다음에도 이어서 말할 수 있다');
await quiet();

// 5. 담당에게 바로 시키기, 물어보기 --------------------------------------------------------
seen.art = 0;
plans.art.push({ tool: ['add_graphic', { graphics: [{ kind: 'circle', start: 2.4, end: 3.4, x: 150, y: 730, w: 440, h: 140 }] }] }, { say: '동그라미를 쳤습니다.' });
await crew.say('가격에 동그라미 쳐 줘', { to: 'art' });
await until(() => feed('say').some((entry) => entry.by === 'art'), 20000, '그림 담당의 대답');
ok(onLane(studio.project, 'graphic').length === 1 && feed('say').some((entry) => entry.by === 'art'), '담당에게 바로 시키면 그 담당이 답한다');
await quiet();
seen.pd = 0; plans.pd.length = 0;
plans.pd.push({ tool: ['ask_person', { question: '제목을 어느 쪽으로 할까요?', options: ['짧게', '길게'] }] }, (now) => ({ say: `답을 들었습니다: ${/사람의 답: (\S+)/.exec(now.results.at(-1))?.[1]}` }));
await crew.say('제목 골라 줘');
const question = await until(() => feed('ask').find((entry) => entry.state === 'open'), 20000, '묻기');
ok(question?.options.length === 2, '총괄이 고르게 물어본다');
crew.answer(question.id, '길게');
await until(() => feed('say').some((entry) => /답을 들었습니다: 길게/.test(entry.text)), 20000, '답 듣기');
ok(feed('say').some((entry) => /답을 들었습니다: 길게/.test(entry.text)), '고른 답이 전해진다', feed('say').at(-1)?.text);
await quiet();

// 6. 이어서 켜기와 오류 ------------------------------------------------------------------
for (const worker of Object.values(crew.workers)) { worker.mind?.close(); worker.mind = null; worker.show('off', ''); }
await wait(900);
seen.pd = 0; plans.pd.length = 0;
plans.pd.push((now) => ({ say: now.heard.some((text) => text.includes('이 원본으로 짧게')) ? '앞의 이야기를 기억합니다.' : '처음 듣습니다.' }));
await crew.say('어디까지 했지?');
await until(() => feed('say').some((entry) => /기억합니다|처음 듣습니다/.test(entry.text)), 30000, '이어 켜기');
ok(feed('say').at(-1).text === '앞의 이야기를 기억합니다.', '꺼졌다가 다시 불러도 앞의 이야기를 이어 간다', feed('say').at(-1).text);
await quiet();
await wait(300);
const kept = JSON.parse(await fs.readFile(path.join(dir, 'data', 'desk', 'sessions.json'), 'utf8'));
ok(kept[`${studio.project.id}/pd`] === crew.sessions[`${studio.project.id}/pd`] && Object.keys(kept).length >= 4, '프로그램을 껐다 켜도 이어 갈 수 있게 대화의 번호를 적어 둔다', JSON.stringify(kept));
seen.pd = 0; plans.pd.length = 0;
plans.pd.push(() => 401);
await crew.say('한 번 더');
const bad = await until(() => feed('note').find((entry) => entry.level === 'bad'), 40000, '로그인 오류');
ok(/로그인/.test(bad?.text ?? ''), '로그인이 풀리면 무엇을 해야 하는지 알려 준다', JSON.stringify(bad));

ok(logs.filter((line) => /오류/.test(line)).length === 0, '프로그램 안의 오류가 없다', logs.join('\n'));
console.log(`\n${count}개 가운데 실패 ${wrong}`);
await app.close();
ai.close();
await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
process.exit(wrong ? 1 : 0);
