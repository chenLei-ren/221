@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8080
where python >nul 2>nul
if %errorlevel%==0 (
  start "" "http://127.0.0.1:%PORT%"
  echo Serving FPV Simulator at http://127.0.0.1:%PORT%
  python -m http.server %PORT%
  goto :eof
)
where py >nul 2>nul
if %errorlevel%==0 (
  start "" "http://127.0.0.1:%PORT%"
  echo Serving FPV Simulator at http://127.0.0.1:%PORT%
  py -m http.server %PORT%
  goto :eof
)
echo [ERROR] Python not found. Please install Python or run any local static server on port 8080.
pause
