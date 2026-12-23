@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js not found. Please install version 22.13 or newer from https://nodejs.org & pause & exit /b 1)
if not exist node_modules (echo First run: installing dependencies... & call npm install || (pause & exit /b 1))
echo Building...
call npm run build || (pause & exit /b 1)
if not "%1"=="nobrowser" if not "%2"=="nobrowser" start "" http://localhost:8080
rem Friends on the same LAN can join by default. To play alone, run: start-game.cmd local
if "%1"=="local" (node dist-server/main.js) else (node dist-server/main.js --host)
pause
