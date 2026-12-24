@echo off
setlocal
cd /d "%~dp0"
title Flow DocuGen
where node.exe >nul 2>&1
if errorlevel 1 (
 echo Install Node.js 26 before starting Flow DocuGen.
 pause
 exit /b 1
)
if not exist node_modules\express\package.json (
 call npm.cmd ci
 if errorlevel 1 goto failed
)
if not exist dist\index.html (
 call npm.cmd run build
 if errorlevel 1 goto failed
)
echo Keep this window open while you use Flow DocuGen. Press Ctrl+C to stop.
node scripts/start.js
if errorlevel 1 goto failed
exit /b 0
:failed
echo Could not start. Check the message above.
pause
exit /b 1
