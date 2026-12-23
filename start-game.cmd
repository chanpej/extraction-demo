@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js not found. Please install version 22.13 or newer from https://nodejs.org & pause & exit /b 1)
if not exist node_modules (echo First run: installing dependencies... & call npm install || (pause & exit /b 1))
echo Building...
call npm run build || (pause & exit /b 1)
rem Friends on the same LAN can join by default. To play alone, run: start-game.cmd local
set "ARGS=--host --open"
if "%1"=="local" set "ARGS=--open"
if "%1"=="nobrowser" set "ARGS=%ARGS:--open=%"
if "%2"=="nobrowser" set "ARGS=%ARGS:--open=%"
node dist-server/main.js %ARGS%
pause
