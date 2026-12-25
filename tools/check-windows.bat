@echo off
cd /d "%~dp0.."
title Skipper check
if exist "runtime\node.exe" set "PATH=%CD%\runtime;%PATH%"
node scripts\check.js
pause
