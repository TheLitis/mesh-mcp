@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install.ps1" -Uninstall %*
set "mesh_setup_status=%errorlevel%"
echo(
pause
exit /b %mesh_setup_status%
