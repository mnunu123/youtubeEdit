// 진짜 브라우저로 창을 열고, 마우스와 키보드로 편집해 본다. 시연도 끝까지 돌려 본다.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { App, SAMPLE } from '../server/app.js';
import { mainOf, onLane, total } from '../shared/project.js';
import { openBrowser } from './fake/browser.js';

let dir; let app; let browser; let page;
const trouble = [];
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const until = async (check, ms = 15000) => { const stop = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > stop) return null; await wait(40); } };
const now = () => app.studio.project;
/** 서버에서 바뀐 것이 화면에도 다 왔을 때까지 기다린다. 사람의 손은 이보다 훨씬 느리다 */
const synced = () => until(() => page.evaluate(async (rev) => (await import('/web/js/store.js')).S.rev === rev, app.studio.rev));
const matches = () => until(async () => page.evaluate(async (want) => { const { S } = await import('/web/js/store.js'); return JSON.stringify(S.project) === want; }, JSON.stringify(now())), 5000);
const main = () => mainOf(now());
const block = (id) => page.locator(`.block[data-id="${id}"]`);
const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 5 }); await page.mouse.move(...to, { steps: 5 }); await page.mouse.up(); };

/** 잘못되면 그때의 화면을 남긴다 */
async function keep(name) {
  const folder = process.env.YOUTUBEEDIT_KEEP;
  console.error(`화면에서 난 오류: ${trouble.join('\n') || '없음'}\n글: ${await page.evaluate(() => document.body.innerText.slice(0, 600)).catch(() => '')}`);
  if (folder) { await fs.mkdir(folder, { recursive: true }); await page.screenshot({ path: path.join(folder, `${name}.png`) }).catch(() => {}); }
}

before(async () => {
  browser = await openBrowser();
  if (!browser) return;
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yte-web-'));
  app = new App({ dir, version: '시험' });
  app.checkEngine = async () => {};
  app.engine = { file: '/claude', version: '9.9.9', login: 'yes', flags: null, models: [{ id: 'claude-opus-5-6', name: 'Opus 5.6' }] };
  await app.begin(0);
  page = await browser.newPage({ viewport: { width: 1536, height: 864 } });
  page.on('pageerror', (error) => trouble.push(error.stack));
  page.on('console', (message) => { if (message.type() === 'error') trouble.push(message.text()); });
  await page.goto(app.server.entryUrl());
  await page.waitForSelector('.room').catch(async (error) => { await keep('처음 화면'); throw error; });
});
after(async () => { await browser?.close(); await app?.close(); if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); });
const go = (name, work) => test(name, async (t) => { if (!browser) { t.skip('브라우저가 없습니다'); return; } try { await work(); } catch (error) { await keep(name); throw error; } });

go('파일을 넣으면 재료 칸에 그림이 나온다', async () => {
  const chooser = app.about().win ? null : page.waitForEvent('filechooser');
  if (chooser) { await page.click('.drawer .btn'); await (await chooser).setFiles({ name: path.basename(SAMPLE), mimeType: 'video/mp4', buffer: await fs.readFile(SAMPLE) }); } else await app.studio.bring([SAMPLE]);
  await page.waitForSelector('.film canvas');
  assert.ok(await until(() => app.studio.gear.get('m1')?.strip));
  assert.equal(Object.values(now().media)[0].name, '국숫집 할머니 원본.mp4');
});

go('시연이 끝까지 돌고, 화면이 서버와 똑같다', async () => {
  await page.evaluate(() => fetch('/api/settings', { method: 'POST', headers: { 'x-youtubeedit': '1', 'content-type': 'application/json' }, body: '{"pace":"fast"}' }));
  await page.click('text=먼저 시연 보기');
  assert.ok(await until(() => app.practice.running));
  const colors = new Set();
  assert.ok(await until(async () => { for (const name of await page.$$eval('.pencil:not(.rest)', (list) => list.map((one) => one.dataset.pen))) colors.add(name); return !app.practice.running; }, 90000), '시연이 끝난다');
  assert.ok(main().length === 9 && onLane(now(), 'caption').length === 13 && onLane(now(), 'title').length === 1 && onLane(now(), 'sfx').length === 2 && onLane(now(), 'graphic').length === 1);
  assert.ok(colors.size >= 5, `움직인 색연필: ${[...colors].join(' ')}`);
  assert.ok(await until(() => page.evaluate(() => document.querySelectorAll('.pencil:not(.rest)').length === 0)), '다 끝나면 연필꽂이로 돌아간다');
  const shown = await until(async () => { const ids = await page.$$eval('.block[data-id]', (list) => list.map((one) => one.dataset.id).sort()); return JSON.stringify(ids) === JSON.stringify(Object.keys(now().items).sort()) && ids; });
  assert.ok(shown, '화면의 조각과 서버의 조각이 같다');
});

go('끌어서 자르고, 되돌린다', async () => {
  const [first, second] = main();
  const box = await block(first.id).boundingBox();
  const captions = onLane(now(), 'caption').length;
  await drag([box.x + box.width - 2, box.y + 40], [box.x + box.width - 42, box.y + 40]);
  assert.ok(await until(() => main()[0].len < first.len));
  assert.equal(main()[1].at, main()[0].len);
  assert.equal(main()[1].id, second.id);
  const moved = onLane(now(), 'caption').at(-1).at;
  await page.keyboard.press('Control+z');
  assert.ok(await until(() => main()[0].len === first.len), '되돌리기');
  assert.ok(onLane(now(), 'caption').at(-1).at > moved && onLane(now(), 'caption').length === captions, '자막도 함께 움직였다가 돌아온다');
  await page.keyboard.press('Control+Shift+z');
  assert.ok(await until(() => main()[0].len < first.len), '다시 하기');
  await page.keyboard.press('Control+z');
  await until(() => main()[0].len === first.len);
  await synced();
});

go('순서를 바꾸고, 나누고, 지운다', async () => {
  const ids = main().map((clip) => clip.id);
  const [a, c] = [await block(ids[0]).boundingBox(), await block(ids[2]).boundingBox()];
  await drag([a.x + 30, a.y + 45], [c.x + c.width - 6, a.y + 45]);
  assert.ok(await until(() => main()[2].id === ids[0]), main().map((clip) => clip.id).join(' '));
  await page.keyboard.press('Control+z');
  assert.ok(await until(() => main()[0].id === ids[0]));
  await synced();
  const ruler = await page.locator('.ruler').boundingBox();
  await page.keyboard.press('Escape');
  await page.mouse.click(a.x + a.width / 2, ruler.y + 10);
  await page.keyboard.press('s');
  assert.ok(await until(() => main().length === ids.length + 1), 'S로 나누기');
  await synced();
  await block(main()[1].id).click({ position: { x: 12, y: 40 } });
  await page.keyboard.press('Delete');
  assert.ok(await until(() => main().length === ids.length), 'Delete로 지우기');
  await synced();
});

go('자막을 눌러 글을 고치고, 화면에서 끌어 옮긴다', async () => {
  const [caption] = onLane(now(), 'caption').slice(2);
  await block(caption.id).click();
  await page.waitForSelector('#words-of');
  await page.fill('#words-of', '손으로 고친 자막');
  await page.keyboard.press('Control+Enter');
  assert.ok(await until(() => now().items[caption.id].text === '손으로 고친 자막'));
  const glass = await page.locator('.glass').boundingBox();
  const k = glass.width / 1080;
  const y = glass.y + now().styles.talk.y * k;
  await drag([glass.x + glass.width / 2, y], [glass.x + glass.width / 2 + 3, y - 70]);
  assert.ok(await until(() => now().items[caption.id].pos), '자리가 생긴다');
  assert.equal(now().items[caption.id].pos.x, 540, '가운데 가까이에서는 가운데에 붙는다');
  assert.ok(Math.abs(now().items[caption.id].pos.y - (now().styles.talk.y - 70 / k)) < 9);
});

go('재생하면 시각이 흐르고, 미리보기에 그림이 나온다', async () => {
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await wait(1800);
  const clock = await page.locator('.clock').innerText();
  await page.keyboard.press('Space');
  assert.match(clock, /^00:0[1-3]\./);
  const seen = await until(() => page.evaluate(() => { const canvas = document.querySelector('.glass canvas'); const { data } = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height * 0.4, 1, 1); return data[0] + data[1] + data[2] > 60; }));
  assert.ok(seen, '검은 화면이 아니다');
});

go('말하면 고른 것과 재생 위치가 함께 전해진다', async () => {
  const heard = [];
  const { say } = app.crew;
  app.crew.say = async (text, options) => { heard.push({ text, ...options }); return { id: 'x' }; };
  await block(onLane(now(), 'caption')[0].id).click();
  await page.fill('#order', '이 자막 더 크게');
  await page.keyboard.press('Enter');
  assert.ok(await until(() => heard.length === 1));
  assert.equal(heard[0].text, '이 자막 더 크게');
  assert.deepEqual(heard[0].context.ids, [onLane(now(), 'caption')[0].id]);
  assert.equal(await page.inputValue('#order'), '');
  await page.click('[data-slot="art"]');
  await page.fill('#order', '더 당겨');
  await page.keyboard.press('Control+Enter');
  assert.ok(await until(() => heard.length === 2));
  assert.deepEqual([heard[1].to, heard[1].now], ['art', true]);
  await page.click('[data-slot="art"]');
  app.crew.say = say;
});

go('에이전트가 만지는 동안에도 내 손이 끼어들 수 있다', async () => {
  // 서버 쪽에서 에이전트가 고치는 것과 거의 동시에 사람도 고친다. 끝에는 둘 다 남고 화면과 서버가 같아야 한다
  const caps = onLane(now(), 'caption').map((cap) => cap.id);
  const work = (async () => { for (const id of caps.slice(4, 10)) { app.studio.do({ type: 'set', id, patch: { size: 90 } }, { by: 'words' }); await wait(25); } })();
  await page.evaluate(async ([id]) => { const { edit } = await import('/web/js/store.js'); for (let i = 0; i < 5; i += 1) await edit({ type: 'set', id, patch: { text: `내가 고침 ${i}` } }); }, [caps[1]]);
  await work;
  assert.ok(await until(() => now().items[caps[1]].text === '내가 고침 4'));
  assert.ok(caps.slice(4, 10).every((id) => now().items[id].size === 90));
  assert.ok(await matches(), '화면이 아는 프로젝트와 서버의 프로젝트가 같다');
});

go('둘이 한꺼번에 조각을 더하고 지워도 화면과 서버가 어긋나지 않는다', async () => {
  // 같은 순간에 서로 조각을 더하면 번호가 겹치기 쉽다. 사이사이에 화면이 서버의 모습을 통째로 다시 받기도 한다
  const many = onLane(now(), 'caption').length;
  const work = (async () => {
    for (let i = 0; i < 90; i += 1) {
      const { ids } = app.studio.do({ type: 'add', items: [{ lane: 'caption', at: 10 + i, len: 20, text: `에이전트 ${i}` }] }, { by: 'words' });
      if (i % 3 === 0) app.studio.do({ type: 'remove', ids }, { by: 'words' });
      await wait(4 + (i % 9));
    }
  })();
  const mine = await page.evaluate(async () => {
    const { edit, refresh } = await import('/web/js/store.js');
    const jobs = [];
    for (let i = 0; i < 40; i += 1) {
      jobs.push(edit({ type: 'add', items: [{ lane: 'caption', at: 200 + i * 5, len: 20, text: `사람 ${i}` }] }));
      if (i % 5 === 0) refresh();
      if (i % 4 === 0) await new Promise((resolve) => { setTimeout(resolve, 3); });
    }
    return (await Promise.all(jobs)).map((got) => got?.ids?.[0]);
  });
  await work;
  assert.equal(new Set(mine).size, 40);
  mine.forEach((id, i) => assert.equal(now().items[id].text, `사람 ${i}`, '서버가 알려 준 번호가 맞다'));
  assert.ok(await matches(), '화면이 아는 프로젝트와 서버의 프로젝트가 같다');
  app.studio.do({ type: 'remove', ids: onLane(now(), 'caption').filter((cap) => /^(사람|에이전트) \d/.test(cap.text)).map((cap) => cap.id) }, { by: 'me' });
  assert.equal(onLane(now(), 'caption').length, many);
  assert.ok(await matches());
});

go('완성본을 만들고 창에서 본다', async () => {
  await page.keyboard.press('Escape');
  await app.settings.set({ outputDir: path.join(dir, 'out') });
  // 시험을 빨리 끝내려고 앞의 두 조각만 남긴다
  app.studio.do({ type: 'remove', ids: main().slice(2).map((clip) => clip.id) }, { by: 'me' });
  await page.click('.controls .btn.main');
  await page.waitForSelector('.sheet');
  await page.click('text=빨리 확인할 것');
  await page.click('.sheet .btn.main');
  const made = await until(() => app.studio.feed.find((entry) => entry.kind === 'film' && entry.state !== 'doing'), 120000);
  assert.equal(made?.state, 'done', made?.hint);
  assert.ok(Math.abs(made.seconds - total(now()) / 30) < 0.05);
  assert.ok((await fs.stat(made.path)).size > 50000);
  await page.click('.filmed .btn:has-text("보기")');
  await page.waitForSelector('video.zoomed');
  assert.ok(await until(() => page.evaluate(() => document.querySelector('video.zoomed').videoWidth === 1080)));
  await page.keyboard.press('Escape');
});

go('화면에 오류가 없었다', async () => { assert.deepEqual(trouble, []); });
