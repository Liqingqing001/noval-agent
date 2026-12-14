@echo off
setlocal
title NovelAgent - Pro trial
where node.exe >nul 2>&1 || goto neednode
where npm.cmd >nul 2>&1 || goto neednode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" || goto neednode
set "CLI=%LOCALAPPDATA%\NovelAgentTrial\0.177.4"
if not exist "%CLI%" mkdir "%CLI%"
if exist "%CLI%\ready.txt" goto run
echo Installing official OpenAI Codex CLI 0.177.4 for this Windows account...
call npm.cmd install --prefix "%CLI%" --no-save --ignore-scripts --include=optional --no-audit --no-fund --registry=https://registry.npmjs.org @openai/codex@0.177.4
if errorlevel 1 goto failed
node "%CLI%\node_modules\@openai\codex\bin\codex.js" --version
if errorlevel 1 goto failed
echo installed>"%CLI%\ready.txt"
:run
node "%~dp0launch.mjs"
if errorlevel 1 goto failed
exit /b 0
:neednode
echo Please install Node.js 22 or newer with npm from https://nodejs.org/ and reopen Start.cmd.
pause
exit /b 1
:failed
echo Startup failed. Check your connection and read README.md.
pause
exit /b 1
