@echo off
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath '%~f0'"
  exit /b
)
cd /d "%~dp0.."
title Skipper window setup
if exist "runtime\node.exe" set "PATH=%CD%\runtime;%PATH%"
node scripts\window-setup.js
pause
