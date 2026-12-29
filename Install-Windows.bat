@echo off
rem The graphical wizard needs Node.js 20 or later. Everything else works without it.
setlocal
cd /d "%~dp0"
node -e "process.exit(parseInt(process.versions.node) >= 20 ? 0 : 1)" >nul 2>&1
if errorlevel 1 goto plain
node scripts\gui-installer.mjs
goto done
:plain
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
:done
set status=%errorlevel%
if not defined MONDOIR_NO_PAUSE pause
exit /b %status%
