@echo off
setlocal
title EDM Studio
cd /d "%~dp0Program" 2>nul
if errorlevel 1 (
  echo The Program folder is missing. Extract the whole ZIP file, then start EDM Studio from the extracted folder.
  pause
  exit /b 1
)
set "STUDIO_CHECK=import openpyxl, xlsxwriter, webview; from webview import FileDialog"
if exist "runtime\python.exe" (
  set "STUDIO_PY=runtime\python.exe"
  goto start
)
set "STUDIO_PY=.venv\Scripts\python.exe"
if exist "%STUDIO_PY%" (
  "%STUDIO_PY%" -c "%STUDIO_CHECK%" >nul 2>nul && goto start
)
rem The first start: use Python 3.11 or newer and install the packages into Program\.venv only.
set "STUDIO_BASE="
for %%P in ("python" "py -3") do if not defined STUDIO_BASE (
  %%~P -c "import sys; sys.exit(sys.version_info < (3, 11))" >nul 2>nul && set "STUDIO_BASE=%%~P"
)
if not defined STUDIO_BASE (
  echo Python 3.11 or newer is required. Install it for your account, then start EDM Studio again.
  pause
  exit /b 1
)
set "STUDIO_PY=%STUDIO_BASE%"
%STUDIO_BASE% -c "%STUDIO_CHECK%" >nul 2>nul && goto start
echo First start: installing the packages with pip. This can take a few minutes.
set "STUDIO_PY=.venv\Scripts\python.exe"
%STUDIO_BASE% -m venv --clear .venv
if errorlevel 1 goto failed
"%STUDIO_PY%" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto offline
:start
set "STUDIO_RUN=%STUDIO_PY%"
if exist "%STUDIO_PY%" set STUDIO_RUN="%STUDIO_PY%"
%STUDIO_RUN% -c "import subprocess, sys; subprocess.Popen([sys.executable, 'app.py', '--desktop-launch'], creationflags=subprocess.CREATE_NO_WINDOW, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)"
if errorlevel 1 goto failed
exit /b 0
:offline
echo.
echo The packages could not be installed. If this network uses its own package server, set it once and start again:
echo   python -m pip config set global.index-url https://YOUR-PACKAGE-SERVER/simple
pause
exit /b 1
:failed
echo Could not start EDM Studio. See the message above.
pause
exit /b 1
