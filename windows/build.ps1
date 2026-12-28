# dist\youtubeEdit 에 실행에 필요한 것만 모으고, 압축 파일과 설치 파일을 만든다.
#   .\windows\build.ps1
# 설치 파일은 Inno Setup 6이 있을 때만 만든다. https://jrsoftware.org/isinfo.php
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dist = Join-Path $root 'dist'
$out = Join-Path $dist 'youtubeEdit'
$version = (Get-Content (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version

# 함께 넣는 Node.js. 버전을 바꿀 때는 https://nodejs.org/dist/<버전>/SHASUMS256.txt 의 win-x64/node.exe 값도 바꾼다
$nodeVersion = 'v26.15.1'
$nodeHash = 'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e'

if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory -Force "$out\app", "$out\runtime" | Out-Null

Write-Host '1. 프로그램 파일 모으기'
foreach ($name in 'server', 'web', 'shared', 'assets') { Copy-Item (Join-Path $root $name) "$out\app\$name" -Recurse }
foreach ($name in 'package.json', 'package-lock.json') { Copy-Item (Join-Path $root $name) "$out\app" }
Copy-Item (Join-Path $root 'THIRD-PARTY.md') $out
Push-Location "$out\app"
npm ci --omit=dev --no-audit --no-fund
if ($LASTEXITCODE) { throw 'npm ci가 실패했습니다' }
Pop-Location
# 영상을 다루는 ffmpeg은 npm이 설치하면서 따로 받는다. 받지 못해도 npm은 성공으로 끝나므로 여기서 확인한다
$ffmpeg = "$out\app\node_modules\ffmpeg-static\ffmpeg.exe"
if (-not (Test-Path $ffmpeg) -or (Get-Item $ffmpeg).Length -lt 20MB) { throw 'ffmpeg.exe를 받지 못했습니다' }
foreach ($name in 'ffmpeg.exe.LICENSE', 'ffmpeg.exe.README') { if (-not (Test-Path "$out\app\node_modules\ffmpeg-static\$name")) { throw "ffmpeg의 $name 파일이 없습니다" } }
& $ffmpeg -hide_banner -version | Select-Object -First 1
if (-not (Get-ChildItem "$out\app\node_modules\@napi-rs\canvas-win32-x64-msvc\*.node")) { throw '화면을 그리는 부품(canvas)이 없습니다' }
# 받아쓰기는 ONNX Runtime이 돌린다. 꾸러미에 모든 컴퓨터용 파일이 들어 있어서 윈도우 x64에서 CPU로 돌 때 쓰는 것만 남긴다
$onnx = "$out\app\node_modules\onnxruntime-node\bin\napi-v6"
if (-not (Test-Path "$onnx\win32\x64\onnxruntime.dll")) { throw '받아쓰기를 돌리는 onnxruntime.dll이 없습니다' }
foreach ($name in 'darwin', 'linux', 'win32\arm64') { if (Test-Path "$onnx\$name") { Remove-Item "$onnx\$name" -Recurse -Force } }
Remove-Item "$onnx\win32\x64\dxcompiler.dll" -Force -ErrorAction SilentlyContinue # 그래픽 카드로 돌릴 때만 쓴다
# onnxruntime.dll은 Visual C++ 실행 파일이 있어야 열린다. 없는 컴퓨터도 있어서 Visual Studio가 나눠 주라고 둔 파일을 옆에 넣는다
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$studio = if (Test-Path $vswhere) { & $vswhere -latest -products * -property installationPath }
$crt = if ($studio) { Get-ChildItem "$studio\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT" -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path "$_\msvcp140_atomic_wait.dll" } | Sort-Object FullName | Select-Object -Last 1 }
if (-not $crt) { throw 'Visual C++ 재배포 폴더를 찾지 못했습니다. 이것이 없으면 받아쓰기가 돌지 않는 컴퓨터가 있습니다' }
foreach ($name in 'msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140.dll', 'vcruntime140_1.dll') { Copy-Item (Join-Path $crt.FullName $name) "$onnx\win32\x64" }
Write-Host "   Visual C++ 실행 파일: $($crt.FullName)"

Write-Host "2. Node.js $nodeVersion 받기"
$node = "$out\runtime\node.exe"
$ProgressPreference = 'SilentlyContinue'
Invoke-WebRequest "https://nodejs.org/dist/$nodeVersion/win-x64/node.exe" -OutFile $node -UseBasicParsing
$got = (Get-FileHash $node -Algorithm SHA256).Hash.ToLower()
if ($got -ne $nodeHash) { Remove-Item $node; throw "받은 node.exe가 공식 파일과 다릅니다: $got" }
Invoke-WebRequest "https://raw.githubusercontent.com/nodejs/node/$nodeVersion/LICENSE" -OutFile "$out\runtime\LICENSE.txt" -UseBasicParsing

Write-Host '3. youtubeEdit.exe 만들기'
$source = (Get-Content "$PSScriptRoot\Launcher.cs" -Raw -Encoding UTF8).Replace('VERSION', $version)
$temp = Join-Path $dist 'Launcher.cs'
[IO.File]::WriteAllText($temp, $source, (New-Object Text.UTF8Encoding $true))
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:winexe /optimize+ /platform:x64 "/win32icon:$PSScriptRoot\icon.ico" /reference:System.Windows.Forms.dll "/out:$out\youtubeEdit.exe" $temp
if ($LASTEXITCODE) { throw 'youtubeEdit.exe를 만들지 못했습니다' }
Remove-Item $temp

Write-Host '4. 압축 파일 만들기'
Compress-Archive $out (Join-Path $dist "youtubeEdit-$version-portable.zip")

Write-Host '5. 설치 파일 만들기'
$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($iscc) {
  & $iscc /Qp "/DAppVersion=$version" "$PSScriptRoot\installer.iss"
  if ($LASTEXITCODE) { throw '설치 파일을 만들지 못했습니다' }
} else {
  Write-Host '   Inno Setup 6이 없어서 건너뜁니다. 압축 파일은 그대로 쓸 수 있습니다.'
}
Get-ChildItem $dist -File | ForEach-Object { '{0}  {1:N1} MB' -f $_.Name, ($_.Length / 1MB) }
