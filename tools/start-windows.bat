@echo off
cd /d "%~dp0.."
title Skipper
if exist "runtime\node.exe" set "PATH=%CD%\runtime;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org, then open this again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing Skipper. This takes a minute or two...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node scripts\setup.js --if-needed && node src\index.js
pause
