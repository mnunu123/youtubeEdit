# 설치 파일을 조용히 설치해서 켜 보고, 화면을 찍고, 지운다. 자동 시험에서 쓴다.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$check = Join-Path $root 'check'
New-Item -ItemType Directory -Force $check | Out-Null
$setup = Get-ChildItem (Join-Path $root 'dist') -Filter 'youtubeEdit-Setup-*.exe' | Select-Object -First 1
$home2 = Join-Path $env:LOCALAPPDATA 'Programs\youtubeEdit'
$exe = Join-Path $home2 'youtubeEdit.exe'

function Assert($ok, $text) { if (-not $ok) { throw "실패: $text" }; Write-Host "확인: $text" }

Start-Process $setup.FullName -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/TASKS=desktopicon', "/LOG=$check\setup.log" -Wait
Assert (Test-Path $exe) '설치된다'
Assert (Test-Path (Join-Path ([Environment]::GetFolderPath('Programs')) 'youtubeEdit.lnk')) '시작 메뉴에 생긴다'
Assert (Test-Path (Join-Path ([Environment]::GetFolderPath('Desktop')) 'youtubeEdit.lnk')) '바탕화면에 생긴다'

node "$root\test\smoke.js" $exe $check
if ($LASTEXITCODE) { throw '설치된 프로그램을 써 보다가 실패했습니다' }

# 켜져 있는 채로 덮어 설치해도 되는지, 지울 때 스스로 꺼지는지 본다
Start-Process $exe '--serve'
Start-Sleep 4
Start-Process $setup.FullName -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$check\setup-again.log" -Wait
Assert (Test-Path $exe) '켜져 있어도 덮어 설치된다'
Start-Process $exe '--serve'
Start-Sleep 4
Start-Process (Join-Path $home2 'unins000.exe') -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -Wait
Start-Sleep 3
Assert (-not (Test-Path $exe)) '지워진다'
Assert (-not (Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$home2*" })) '지우면 뒤에서 돌던 것도 꺼진다'
