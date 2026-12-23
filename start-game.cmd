@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo 没有找到 Node.js，请先从 https://nodejs.org 安装 22.13 或更新版本 & pause & exit /b 1)
if not exist node_modules (echo 首次运行，正在安装依赖... & call npm install || (pause & exit /b 1))
echo 正在构建...
call npm run build || (pause & exit /b 1)
if not "%1"=="nobrowser" if not "%2"=="nobrowser" start "" http://localhost:8080
rem 默认允许同一局域网的朋友加入；只想自己玩可以用 start-game.cmd local
if "%1"=="local" (node dist-server/main.js) else (node dist-server/main.js --host)
pause
