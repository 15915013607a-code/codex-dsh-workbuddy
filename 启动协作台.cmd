@echo off
setlocal
cd /d "%~dp0"
node console.cjs --open
if errorlevel 1 pause
