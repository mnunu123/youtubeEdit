@echo off
rem Runs youtubeEdit from source. Korean text is kept out of this file on purpose:
rem cmd.exe can misread UTF-8 batch files on some Windows versions.
setlocal
cd /d "%~dp0"
title youtubeEdit

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto nonode

if not exist "node_modules\@napi-rs\canvas\index.js" (
  echo Installing parts. This happens only once.
  call npm ci --omit=dev --no-audit --no-fund
)

node server\main.js %*
if errorlevel 1 pause
exit /b

:nonode
echo youtubeEdit needs Node.js 22 or newer. Opening the download page.
start "" https://nodejs.org/ko/download
pause
exit /b 1
