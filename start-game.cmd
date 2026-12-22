@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo 没有找到 Node.js，请先从 https://nodejs.org 安装 22.13 或更新版本 & pause & exit /b 1)
if not exist node_modules (echo 首次运行，正在安装依赖... & call npm install || (pause & exit /b 1))
echo 正在构建...
call npm run build || (pause & exit /b 1)
if not "%1"=="nobrowser" if not "%2"=="nobrowser" start "" http://localhost:8080
if "%1"=="lan" (node dist-server/main.js --host) else (node dist-server/main.js)
pause
