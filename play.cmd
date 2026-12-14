@echo off
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed. Install Node.js 20.19+ or 22.12+ first.
  echo   https://nodejs.org/
  echo.
  pause
  exit /b 1
)

if not exist "dist\index.html" (
  echo.
  echo   DEAD AIR - first run, installing and building...
  echo.
  call npm install
  if errorlevel 1 goto :error
  call npm run build
  if errorlevel 1 goto :error
)

node play.mjs %*
goto :eof

:error
echo.
echo   Build failed. Check that Node.js 20+ is installed and try again.
pause
