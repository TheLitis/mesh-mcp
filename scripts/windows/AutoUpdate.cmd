@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
if not exist "%LOCALAPPDATA%\MeshMcp\app\scripts\Update.ps1" (
  echo Run Install.cmd first.
  pause
  exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\MeshMcp\app\scripts\Update.ps1" %*
set "mesh_result=%errorlevel%"
pause
exit /b %mesh_result%
