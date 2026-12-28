// 이 창구는 내 컴퓨터의 youtubeEdit 창에서만 쓸 수 있어야 한다.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { App } from '../server/app.js';

let dir;
let app;
let base;
let cookie;
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yte-http-'));
  app = new App({ dir, version: '시험' });
  app.checkEngine = async () => {};
  await app.begin(0);
  base = `http://127.0.0.1:${app.server.port}`;
});
after(async () => { await app.close(); await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); });

/** 헤더를 마음대로 적어 보낸다. fetch는 Host를 바꾸지 못하게 막는다 */
const ask = (where, { method = 'GET', headers = {}, body = '' } = {}) => new Promise((resolve, reject) => {
  const request = http.request(`${base}${where}`, { method, headers }, (response) => { const parts = []; response.on('data', (part) => parts.push(part)); response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text: Buffer.concat(parts).toString('utf8'), size: Buffer.concat(parts).length })); });
  request.on('error', reject);
  request.end(body);
});
const mine = (more = {}) => ({ cookie, 'x-youtubeedit': '1', ...more });

test('표 없이는 아무것도 보이지 않는다', async () => {
  for (const where of ['/', '/api/state', '/media/m1', '/web/js/main.js', '/api/events']) assert.equal((await ask(where)).status, 401, where);
});

test('일회용 주소는 한 번만 쓸 수 있다', async () => {
  const url = new URL(app.server.entryUrl());
  const first = await ask(url.pathname + url.search);
  assert.equal(first.status, 303);
  const [set] = first.headers['set-cookie'];
  assert.match(set, /HttpOnly; SameSite=Strict/);
  [cookie] = set.split(';');
  assert.equal((await ask(url.pathname + url.search)).status, 401);
  assert.equal((await ask('/', { headers: { cookie } })).status, 200);
});

test('다른 사이트에서 온 요청은 받지 않는다', async () => {
  assert.equal((await ask('/api/state', { headers: mine({ origin: 'https://evil.example' }) })).status, 403);
  assert.equal((await ask('/api/state', { headers: mine({ host: `evil.example:${app.server.port}` }) })).status, 403);
  assert.equal((await ask('/api/undo', { method: 'POST', headers: { cookie } })).status, 403, '표시 헤더가 없는 요청');
  assert.equal((await ask('/api/undo', { method: 'POST', headers: mine() })).status, 200);
});

test('프로그램 폴더 밖의 파일은 주지 않는다', async () => {
  for (const where of ['/web/../package.json', '/web/%2e%2e/package.json', '/web/..%2fserver/app.js', '/shared/../../etc/passwd', '/server/app.js', '/assets/sample/words.json', '/hear/..%2f..%2fpackage.json']) assert.ok([400, 404].includes((await ask(where, { headers: mine() })).status), where);
  assert.equal((await ask('/shared/ops.js', { headers: mine() })).status, 200);
});

test('화면에서 할 수 없는 편집은 거절한다', async () => {
  const send = (op) => ask('/api/do', { method: 'POST', headers: mine({ 'content-type': 'application/json' }), body: JSON.stringify({ op }) });
  assert.equal((await send({ type: 'media.add', media: { id: 'm1', path: '/etc/passwd' } })).status, 400);
  assert.equal((await send({ type: 'restore', project: {} })).status, 400);
  assert.equal((await send({ type: 'project', patch: { name: '새 이름' } })).status, 200);
  const wrong = await send({ type: 'remove', ids: ['c99'] });
  assert.equal(wrong.status, 400);
  assert.match(JSON.parse(wrong.text).error, /c99/);
});

test('에이전트의 창구는 저마다의 표가 있어야 열린다', async () => {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal((await ask('/hands', { method: 'POST', body })).status, 401);
  assert.equal((await ask('/hands', { method: 'POST', body, headers: { authorization: 'Bearer nope' } })).status, 401);
  const { token } = app.crew.workers.words;
  assert.equal((await ask('/hands', { method: 'POST', body, headers: { authorization: `Bearer ${token}`, origin: base } })).status, 403, '웹페이지에서 온 요청');
  const good = await ask('/hands', { method: 'POST', body, headers: { authorization: `Bearer ${token}` } });
  assert.equal(good.status, 200);
  const names = JSON.parse(good.text).result.tools.map((tool) => tool.name);
  assert.ok(names.includes('add_captions') && !names.includes('assign') && !names.includes('make_film'));
});

test('영상은 필요한 토막만 보낸다', async () => {
  await app.openSample();
  const part = await ask('/media/m1', { headers: mine({ range: 'bytes=100-199' }) });
  assert.equal(part.status, 206);
  assert.equal(part.size, 100);
  assert.match(part.headers['content-range'], /^bytes 100-199\//);
  assert.equal((await ask('/media/m1', { headers: mine({ range: 'bytes=99999999999-' }) })).status, 416);
});
