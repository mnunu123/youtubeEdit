// 윈도우에서만 되는 일들: 창 열기, 파일과 폴더 고르기, 탐색기에서 보기.
// 다른 운영체제에서는 할 수 있는 만큼만 하고 조용히 넘어간다.
import fs from 'node:fs';
import path from 'node:path';
import { EXTENSIONS } from './media/ffmpeg.js';
import { capture, openDetached, which } from './proc.js';

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
export const canPick = WIN;

const isFile = (file) => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};
/** 설치된 브라우저 위치 */
export function findBrowser(kind, env = process.env) {
  if (WIN) {
    const tail = kind === 'chrome' ? ['Google', 'Chrome', 'Application', 'chrome.exe'] : ['Microsoft', 'Edge', 'Application', 'msedge.exe'];
    return [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean).map((base) => path.join(base, ...tail)).find(isFile) ?? null;
  }
  if (MAC) {
    const app = kind === 'chrome' ? 'Google Chrome' : 'Microsoft Edge';
    const file = `/Applications/${app}.app/Contents/MacOS/${app}`;
    return isFile(file) ? file : null;
  }
  return (kind === 'chrome' ? ['google-chrome', 'google-chrome-stable', 'chromium'] : ['microsoft-edge']).map((name) => which(name)).find(Boolean) ?? null;
}

/** 프로그램 창을 연다. 주소창 없는 브라우저 창을 앱처럼 쓴다 */
export function openWindow(url) {
  const browser = findBrowser('msedge') ?? findBrowser('chrome');
  if (browser) return openDetached(browser, [`--app=${url}`, '--window-size=1520,940', '--autoplay-policy=no-user-gesture-required']);
  if (WIN) return openDetached('explorer.exe', [url]);
  return openDetached(MAC ? 'open' : 'xdg-open', [url]);
}

/** 파일이 있는 폴더를 열고 그 파일을 골라 둔다 */
export function showInFolder(file) {
  if (WIN) return openDetached('explorer.exe', isFile(file) ? [`/select,"${file}"`] : [file], { windowsVerbatimArguments: isFile(file) });
  if (MAC) return openDetached('open', isFile(file) ? ['-R', file] : [file]);
  return openDetached('xdg-open', [isFile(file) ? path.dirname(file) : file]);
}

/** 파일을 기본 프로그램으로 연다 */
export function openFile(file) {
  if (WIN) return openDetached('explorer.exe', [file]);
  return openDetached(MAC ? 'open' : 'xdg-open', [file]);
}

/** 글자를 명령줄에 끼워 넣지 않고 환경 변수로 넘긴다 */
const powershell = (script, env, timeoutMs) => capture(which('powershell') ?? 'powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', '-'], { input: `[Console]::OutputEncoding = [Text.Encoding]::UTF8\n${script}\n`, env, timeoutMs });

const PICK_FILES = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = $env:YTE_TITLE
$dialog.Filter = $env:YTE_FILTER
$dialog.Multiselect = $true
if ($env:YTE_START) { $dialog.InitialDirectory = $env:YTE_START }
if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { $dialog.FileNames | ForEach-Object { [Console]::WriteLine($_) } }
`;
const PICK_FOLDER = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = $env:YTE_TITLE
$dialog.SelectedPath = $env:YTE_START
if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::WriteLine($dialog.SelectedPath) }
`;
const lines = (text) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

export async function pickFiles(startAt = '') {
  if (!WIN) return [];
  const end = await powershell(PICK_FILES, { YTE_TITLE: '편집할 영상, 사진, 소리를 고르세요', YTE_FILTER: `영상, 사진, 소리|${EXTENSIONS.map((one) => `*.${one}`).join(';')}|모든 파일|*.*`, YTE_START: startAt }, 10 * 60000);
  return lines(end.stdout);
}
export async function pickFolder(title, startAt = '') {
  if (!WIN) return null;
  const end = await powershell(PICK_FOLDER, { YTE_TITLE: title, YTE_START: startAt }, 10 * 60000);
  return lines(end.stdout)[0] ?? null;
}

/** Claude Code의 공식 로그인 명령을 새 창에서 띄운다. 로그인은 사람이 그 창에서 한다 */
export function openLogin(file) {
  if (!WIN) return false;
  openDetached(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"start "Claude Code" cmd.exe /d /s /k ""${file}" auth login""`], { windowsVerbatimArguments: true, windowsHide: true });
  return true;
}
