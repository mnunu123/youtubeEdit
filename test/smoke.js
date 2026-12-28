// 완성된 프로그램을 실제로 켜서 처음부터 끝까지 한 번 써 본다.
//   node test/smoke.js                                          소스로 켜 본다
//   node test/smoke.js "C:\...\youtubeEdit.exe" [그림을 남길 폴더]   만들어진 프로그램으로 켜 본다
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture } from '../server/proc.js';
import { openBrowser } from './fake/browser.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === 'win32';
const [program = process.execPath, shots = ''] = process.argv.slice(2);
const first = program === process.execPath ? [path.join(here, '..', 'server', 'main.js')] : [];
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const step = (text) => console.log(`확인: ${text}`);
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'youtubeEdit 시험 '));
const data = path.join(home, '자료 폴더');
const env = { ...process.env, CI: '1', YOUTUBEEDIT_HOME: data, YOUTUBEEDIT_PORT: '4931' };
const launch = (...flags) => spawn(program, [...first, ...flags], { env, stdio: 'ignore', detached: true });
const start = (...flags) => new Promise((resolve, reject) => { launch(...flags).on('exit', resolve).on('error', reject); });
const note = async () => JSON.parse(await fs.readFile(path.join(data, 'server.json'), 'utf8').catch(() => 'null'));
const log = () => fs.readFile(path.join(data, 'log.txt'), 'utf8').catch(() => '');
async function until(check, what, ms = 60000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) { const value = await check(); if (value) return value; await wait(150); }
  throw new Error(`기다렸지만 되지 않음: ${what}\n${await log()}`);
}
const powershell = async (script) => (await capture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], { input: `[Console]::OutputEncoding=[Text.Encoding]::UTF8\n${script}\n`, timeoutMs: 60000 })).stdout.trim();

launch('--serve').unref();
const server = await until(note, '서버가 켜지기');
const base = `http://127.0.0.1:${server.port}`;
step(`켜졌다 (자리 ${server.port})`);

const entry = async () => (await (await fetch(`${base}/api/ticket`, { method: 'POST', headers: { 'x-youtubeedit': '1', 'x-youtubeedit-secret': server.secret } })).json()).url;
const browser = await openBrowser();
assert.ok(browser, '시험할 브라우저(Edge나 Chrome)가 없습니다');
const page = await browser.newPage({ viewport: { width: 1536, height: 864 } });
const trouble = [];
page.on('pageerror', (error) => trouble.push(error.stack));
page.on('console', (message) => { if (message.type() === 'error') trouble.push(message.text()); });
await page.goto(await entry());
await page.waitForSelector('.room');
const call = (method, where, body) => page.evaluate(async ([m, w, b]) => { const answer = await fetch(w, { method: m, headers: { 'x-youtubeedit': '1', 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: answer.status, ...(await answer.json()) }; }, [method, where, body]);
if (shots) { await fs.mkdir(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, 'edge-first.png') }); }

await call('POST', '/api/settings', { pace: 'fast', outputDir: path.join(home, '완성본') });
await call('POST', '/api/practice', {});
await wait(14000);
if (shots) await page.screenshot({ path: path.join(shots, 'edge-working.png') });
const whole = await until(async () => { const state = await call('GET', '/api/state'); return !state.practice && state.feed.some((entryOf) => /시연이 끝났습니다/.test(entryOf.text)) && state; }, '시연이 끝나기', 120000);
assert.equal(Object.values(whole.project.items).filter((item) => item.lane === 'caption').length, 13);
step('시연이 끝까지 돈다');
if (shots) await page.screenshot({ path: path.join(shots, 'edge-done.png') });

await call('POST', '/api/film', { name: '시험 완성본', quality: 'fast' });
const film = await until(async () => (await call('GET', '/api/state')).feed.find((entryOf) => entryOf.kind === 'film' && entryOf.state !== 'doing'), '완성본', 240000);
assert.equal(film.state, 'done', film.hint);
const made = await fs.stat(film.path);
assert.ok(made.size > 300000);
step(`완성본이 나온다 (${film.seconds.toFixed(1)}초, ${(made.size / 1e6).toFixed(1)}MB, ${film.lufs.toFixed(1)} LUFS)`);
if (shots) await fs.copyFile(film.path, path.join(shots, 'film.mp4'));
assert.deepEqual(trouble, []);
step('화면에 오류가 없다');
await browser.close();

if (program !== process.execPath) assert.equal(await start('--serve'), 0, '이미 켜져 있을 때 또 켜면 조용히 끝난다');
assert.equal(await start('--quit'), 0);
await until(async () => !(await note()), '꺼지기');
step('꺼진다');

if (WIN && program !== process.execPath) { // 그냥 켜면 주소창 없는 창이 뜨고, 그 창을 닫으면 프로그램도 꺼진다
  launch().unref();
  await until(note, '다시 켜지기');
  const windowOf = () => powershell("Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -like '*--app=http://127.0.0.1:*' } | Select-Object -First 1 -ExpandProperty ProcessId");
  const id = await until(windowOf, '창이 열리기');
  step('창이 열린다');
  await wait(6000);
  if (shots) await powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${path.join(shots, 'desktop.png')}')`);
  await powershell(`Stop-Process -Id ${id} -Force`);
  await until(async () => !(await note()), '창을 닫으면 꺼지기', 60000);
  step('창을 닫으면 저절로 꺼진다');
}
await fs.rm(home, { recursive: true, force: true }).catch(() => {});
process.exit(0);
