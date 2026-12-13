@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "root=%LOCALAPPDATA%\MeshMcp"
if not exist "%root%\app\src\pair.mjs" goto missing
for /d %%D in ("%root%\runtime\node-v*") do if exist "%%D\node.exe" (
  "%%D\node.exe" "%root%\app\src\pair.mjs"
  goto done
)
:missing
echo Run Install.cmd first.
:done
pause
