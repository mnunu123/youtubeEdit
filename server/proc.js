// 다른 프로그램을 찾고, 실행하고, 확실히 끝내는 일을 맡는다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WIN = process.platform === 'win32';
export const running = new Set();

const isFile = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};
const envValue = (env, name) => {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key ? env[key] : '';
};

/** PATH에 아직 안 올라왔어도 찾을 수 있게, 설치 프로그램들이 흔히 쓰는 자리를 더 본다 */
function usualDirs(env) {
  const home = os.homedir();
  if (!WIN) return [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  const appData = envValue(env, 'APPDATA');
  const local = envValue(env, 'LOCALAPPDATA');
  return [path.join(home, '.local', 'bin'), appData && path.join(appData, 'npm'), local && path.join(local, 'Microsoft', 'WinGet', 'Links'), local && path.join(local, 'pnpm')].filter(Boolean);
}

/** 프로그램 위치를 찾는다. 현재 폴더에 심어 둔 가짜를 집지 않도록 절대 경로만 본다 */
export function which(name, env = process.env) {
  if (path.isAbsolute(name)) return isFile(name) ? name : null;
  for (const dir of [...envValue(env, 'PATH').split(path.delimiter), ...usualDirs(env)]) {
    if (!dir || !path.isAbsolute(dir)) continue;
    for (const ending of WIN ? ['.exe', '.cmd', '.bat'] : ['']) {
      const file = path.join(dir, name + ending);
      if (isFile(file)) return file;
    }
  }
  return null;
}

/** npm이 윈도우에 만드는 .cmd 껍데기 안에서 진짜 파일을 찾는다. 바로 부르면 cmd.exe의 따옴표 문제를 피한다 */
export function readShim(text, dir) {
  const m = /"%(?:~dp0|dp0%)\\?([^"%]+)"\s+%\*/i.exec(text);
  if (!m) return null;
  const target = path.win32.join(dir, m[1]);
  if (/\.exe$/i.test(target)) return { file: target, args: [] };
  if (/\.[cm]?js$/i.test(target) || /%_prog%/i.test(text)) return { file: process.execPath, args: [target] };
  return null;
}

function quoteForCmd(arg) {
  if (/["%\r\n]/.test(arg)) throw new Error(`윈도우 명령줄로 넘길 수 없는 글자가 들어 있어요: ${arg}`);
  return `"${arg}"`;
}

/** 실제로 띄울 파일과 인자를 정한다 */
export function commandFor(file, args) {
  if (/\.[cm]?js$/i.test(file)) return { file: process.execPath, args: [file, ...args] };
  if (!WIN || !/\.(cmd|bat)$/i.test(file)) return { file, args };
  const shim = readShim(fs.readFileSync(file, 'utf8'), path.dirname(file));
  if (shim && isFile(shim.args[0] ?? shim.file)) return { file: shim.file, args: [...shim.args, ...args] };
  const line = [file, ...args].map(quoteForCmd).join(' ');
  return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], verbatim: true };
}

/** 이 프로그램을 Claude Code 안에서 켰더라도 자식이 헷갈리지 않게 표시를 지운다 */
export function childEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const key of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'NODE_OPTIONS']) if (!(key in extra)) delete env[key];
  return env;
}

/** 자식이 띄운 프로그램까지 함께 끝낸다 */
export function killTree(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (WIN) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
    return;
  }
  const send = (signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      child.kill(signal);
    }
  };
  send('SIGTERM');
  setTimeout(() => { if (child.exitCode === null && child.signalCode === null) send('SIGKILL'); }, 3000).unref();
}
export const killAll = () => { for (const child of running) killTree(child); };

/** 프로그램을 띄운다. 끝나면 목록에서 빠진다 */
export function start(file, args, { cwd, env, stdio = ['pipe', 'pipe', 'pipe'] } = {}) {
  const command = commandFor(file, args);
  const child = spawn(command.file, command.args, { cwd, env: childEnv(env), stdio, windowsHide: true, detached: !WIN, windowsVerbatimArguments: command.verbatim === true });
  running.add(child);
  child.on('error', () => running.delete(child));
  child.on('close', () => running.delete(child));
  return child;
}

/** 짧은 명령을 실행하고 출력 전체를 받는다 */
export function capture(file, args, { timeoutMs = 15000, input = '', ...options } = {}) {
  return new Promise((resolve, reject) => {
    const child = start(file, args, options);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => killTree(child), timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr = (stderr + chunk).slice(-8000); });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr: stderr.trim() }); });
  });
}

/** 이 프로그램과 상관없이 계속 떠 있을 창을 연다 (브라우저, 탐색기) */
export function openDetached(file, args, options = {}) {
  const child = spawn(file, args, { detached: true, stdio: 'ignore', env: childEnv(), ...options });
  child.on('error', () => {});
  child.unref();
  return child;
}
