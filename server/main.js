// youtubeEdit를 켜는 곳.
//   node server/main.js           창을 연다. 이미 켜져 있으면 그 창을 다시 연다
//   node server/main.js --serve   창 없이 켜고, 들어갈 주소를 적어 준다 (시험할 때)
//   node server/main.js --quit    켜져 있는 youtubeEdit를 끈다
import fs from 'node:fs/promises';
import path from 'node:path';
import { App } from './app.js';
import { ROOT, dataDir } from './paths.js';
import { openWindow } from './windows.js';

const FIRST_PORT = Number(process.env.YOUTUBEEDIT_PORT) || 4870;
const EMPTY = 25000; // 창이 모두 닫히고 이만큼 지나면 스스로 끈다
const flags = new Set(process.argv.slice(2));
const dir = dataDir();
const noteFile = path.join(dir, 'server.json');
const logFile = path.join(dir, 'log.txt');
const { version } = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function log(text) {
  const line = `${new Date().toISOString()} ${text}\n`;
  process.stdout.write(line);
  try {
    const size = (await fs.stat(logFile).catch(() => null))?.size ?? 0;
    if (size > 1024 * 1024) await fs.rename(logFile, `${logFile}.old`);
    await fs.appendFile(logFile, line);
  } catch {
    // 기록을 못 남겨도 프로그램은 돌아야 한다
  }
}

/**
 * 이미 켜져 있는 youtubeEdit에 부탁한다. 켜져 있지 않으면 false
 * @param wish 'check' 켜져 있는지만 본다 | 'open' 창을 연다 | 'quit' 끈다
 */
async function askRunning(wish) {
  try {
    const { port, secret } = JSON.parse(await fs.readFile(noteFile, 'utf8')); // 끌 때 지우는 파일이다
    const base = `http://127.0.0.1:${port}`;
    const response = await fetch(`${base}/api/ticket`, { method: 'POST', headers: { 'x-youtubeedit': '1', 'x-youtubeedit-secret': secret }, signal: AbortSignal.timeout(3000) });
    if (!response.ok) return false;
    const { url } = await response.json();
    if (wish === 'open') openWindow(url);
    if (wish === 'quit') {
      const entered = await fetch(url, { redirect: 'manual' });
      const cookie = entered.headers.get('set-cookie').split(';')[0];
      await fetch(`${base}/api/quit`, { method: 'POST', headers: { 'x-youtubeedit': '1', cookie } });
    }
    return true;
  } catch {
    return false;
  }
}

async function begin() {
  await fs.mkdir(dir, { recursive: true });
  if (flags.has('--quit')) { // 설치 프로그램이 파일을 바꾸기 전에 부른다. 정말 꺼질 때까지 기다린다
    if (await askRunning('quit')) for (let i = 0; i < 100 && await askRunning('check'); i += 1) await wait(100);
    return;
  }
  const wish = flags.has('--serve') ? 'check' : 'open';
  if (await askRunning(wish)) return;

  let app = null;
  let closing = false;
  const quit = async () => {
    if (closing) return;
    closing = true;
    await log('끕니다');
    await fs.rm(noteFile, { force: true });
    await app?.close().catch((error) => log(`끄는 중 오류: ${error.message}`));
    process.exit(0);
  };
  app = new App({ dir, version, log, onQuit: quit });
  let open = false;
  for (let port = FIRST_PORT; !open && port <= FIRST_PORT + 20; port += 1) {
    try {
      await app.begin(port);
      open = true;
    } catch (error) {
      if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
      await wait(600); // 거의 동시에 두 번 켰을 수 있다. 먼저 켜진 것이 있으면 양보한다
      if (port === FIRST_PORT && await askRunning(wish)) return;
    }
  }
  if (!open) throw new Error('쓸 수 있는 자리(포트)를 찾지 못했습니다.');

  const { port, secret } = app.server;
  await fs.writeFile(noteFile, JSON.stringify({ port, secret, pid: process.pid }), { mode: 0o600 });
  await log(`켰습니다. 버전 ${version}, 자리 ${port}`);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, quit);
  process.on('uncaughtException', (error) => log(`예상하지 못한 오류: ${error.stack}`));
  process.on('unhandledRejection', (error) => log(`예상하지 못한 오류: ${error?.stack ?? error}`));

  if (flags.has('--serve')) { process.stdout.write(`들어갈 주소 ${app.server.entryUrl()}\n`); return; }
  openWindow(app.server.entryUrl());
  // 창이 모두 닫히면 하던 일을 마치고 스스로 끈다
  let empty = Date.now() + 60000; // 처음 창이 뜰 때까지는 넉넉히 기다린다
  setInterval(() => {
    if (app.server.streams.size || app.busy()) empty = Date.now() + EMPTY;
    else if (Date.now() > empty) quit();
  }, 2000);
}

begin().catch(async (error) => {
  await log(`켜지 못했습니다: ${error.stack}`);
  process.exit(1);
});
