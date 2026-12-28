// 윈도우에서만 되는 일을 실제로 해 본다: 파일 고르는 창에서 골라 넣기, 폴더 고르기 취소.
//   node test/windows.js [그림을 남길 폴더]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { capture } from '../server/proc.js';
import { pickFiles, pickFolder } from '../server/windows.js';

const shots = process.argv[2] ?? '';
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
// 한글은 환경 변수로 넘긴다. 표준 입력으로 넘기면 윈도우 PowerShell이 다른 글자로 읽는다
const powershell = async (script, env = {}) => { const end = await capture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], { input: `[Console]::OutputEncoding=[Text.Encoding]::UTF8\n${script}\n`, env, timeoutMs: 60000 }); return `${end.stdout}${end.stderr ? `\n${end.stderr}` : ''}`.trim(); };
// 글쇠를 보내면 그때 맨 앞에 있는 창이 받아 버린다. 그래서 고르는 창을 찾아 이름 칸에 직접 적고 여는 단추를 누른다
const HANDS = `Add-Type -Namespace YTE -Name Win -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string kind, string title); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr w, string l); [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessage")] public static extern IntPtr Read(IntPtr window, uint message, IntPtr w, System.Text.StringBuilder l); [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);'`;
async function choose(title, file) {
  let pressed = false;
  let said = '';
  for (let i = 0; i < 25; i += 1) {
    // 창은 이름 칸이 생긴 다음에도 잠시 더 꾸며지면서 적은 글을 지운다. 그래서 적고 나서 그대로인지 보고 누른다
    said = await powershell(`${HANDS}
$zero = [IntPtr]::Zero
$dialog = [YTE.Win]::FindWindow('#32770', $env:YTE_WANT)
$name = if ($dialog -ne $zero) { [YTE.Win]::FindWindowEx([YTE.Win]::FindWindowEx([YTE.Win]::GetDlgItem($dialog, 1148), $zero, 'ComboBox', $null), $zero, 'Edit', $null) } else { $zero }
if ($name -ne $zero) { Start-Sleep -Milliseconds 1200; [void][YTE.Win]::SendMessage($name, 0x000C, $zero, $env:YTE_FILE); Start-Sleep -Milliseconds 500 }
$text = New-Object System.Text.StringBuilder 600
if ($name -ne $zero) { [void][YTE.Win]::Read($name, 0x000D, [IntPtr]600, $text) }
if ($name -ne $zero -and $text.ToString() -eq $env:YTE_FILE) { [void][YTE.Win]::PostMessage($dialog, 0x0111, [IntPtr]1, [YTE.Win]::GetDlgItem($dialog, 1)); Start-Sleep -Milliseconds 900; "pressed" }
"dialog=$dialog name=$name text=$text"`, { YTE_WANT: title, YTE_FILE: file });
    if (pressed && /^dialog=0 /m.test(said)) return;
    if (/^pressed$/m.test(said)) pressed = true;
    await wait(300);
  }
  await look('고르는 창에서 막힘.png');
  throw new Error(`"${title}" 창에서 고르지 못했습니다: ${said}`);
}
async function look(name) {
  if (shots) await powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save($env:YTE_SHOT)`, { YTE_SHOT: path.join(shots, name) });
}
const inTime = (work, ms, what) => Promise.race([work, wait(ms).then(async () => { await look('고르는 창에서 막힘.png'); const open = await powershell('Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.ProcessName + ": " + $_.MainWindowTitle }'); throw new Error(`${what}. 지금 떠 있는 창:\n${open}`); })]);

try {
  if (shots) await fs.mkdir(shots, { recursive: true });
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'yte 한글 '));
  const file = path.join(dir, '할머니 (1).mp4');
  await fs.writeFile(file, 'x');
  const picking = pickFiles();
  await choose('편집할 영상, 사진, 소리를 고르세요', file);
  const got = await inTime(picking, 30000, '골랐는데 창이 닫히지 않습니다');
  assert.deepEqual(got.map((one) => path.basename(one)), [path.basename(file)]);
  assert.equal((await fs.stat(got[0])).size, 1);
  console.log('확인: 고르는 창에서 한글 이름의 파일을 골라 넣는다');
  const folder = pickFolder('시험할 폴더를 고르세요');
  await wait(4000);
  await look('폴더 고르는 창.png');
  await powershell("Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*-STA -Command -*' -and $_.ProcessId -ne $PID } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }");
  assert.equal(await inTime(folder, 30000, '닫았는데 기다리고 있습니다'), null);
  console.log('확인: 고르지 않고 닫으면 아무 일도 없다');
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
