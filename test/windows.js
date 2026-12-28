// 윈도우에서만 되는 일을 실제로 해 본다: 파일 고르는 창에서 골라 넣기, 폴더 고르기 취소.
//   node test/windows.js
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { capture } from '../server/proc.js';
import { pickFiles, pickFolder } from '../server/windows.js';

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
// 한글은 환경 변수로 넘긴다. 표준 입력으로 넘기면 윈도우 PowerShell이 다른 글자로 읽는다
const powershell = async (script, env = {}) => (await capture('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', '-'], { input: `[Console]::OutputEncoding=[Text.Encoding]::UTF8\n${script}\n`, env, timeoutMs: 60000 })).stdout.trim();
/** 창이 뜨면 글쇠를 누른다 */
async function press(title, keys) {
  for (let i = 0; i < 40; i += 1) {
    const got = await powershell('Add-Type -AssemblyName System.Windows.Forms\n$shell = New-Object -ComObject WScript.Shell\nif ($shell.AppActivate($env:YTE_WANT)) { Start-Sleep -Milliseconds 900; [System.Windows.Forms.SendKeys]::SendWait($env:YTE_KEYS); "ok" }', { YTE_WANT: title, YTE_KEYS: keys });
    if (got.includes('ok')) return;
    await wait(500);
  }
  const open = await powershell('Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.ProcessName + ": " + $_.MainWindowTitle }');
  throw new Error(`"${title}" 창이 뜨지 않았습니다. 지금 떠 있는 창:\n${open}`);
}
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yte'));
const file = path.join(dir, 'clip.mp4');
await fs.writeFile(file, 'x');
const picking = pickFiles();
await press('편집할 영상, 사진, 소리를 고르세요', `${file.replace(/[+^%~(){}[\]]/g, '{$&}')}{ENTER}`);
assert.deepEqual((await picking).map((one) => one.toLowerCase()), [file.toLowerCase()]);
console.log('확인: 고르는 창에서 파일을 골라 넣는다');
const folder = pickFolder('시험할 폴더를 고르세요');
await wait(4000);
await powershell("Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*-STA -Command -*' -and $_.ProcessId -ne $PID } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }");
assert.equal(await folder, null);
console.log('확인: 고르지 않고 닫으면 아무 일도 없다');
process.exit(0);
