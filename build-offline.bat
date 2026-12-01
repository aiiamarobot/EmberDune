@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on your PATH.
  echo Please install Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

if not exist "node_modules\vite-plugin-singlefile" (
  echo Installing project dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

echo Building standalone offline HTML...
call npm run build:offline
if errorlevel 1 (
  echo Offline build failed.
  pause
  exit /b 1
)

echo.
echo Done! Open "dist-offline\EmberduneChronicles.html" directly in your browser.
start "" "%~dp0dist-offline\EmberduneChronicles.html"
pause
