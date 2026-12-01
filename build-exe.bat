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

echo Building Emberdune Chronicles portable Windows .exe...
call npm run build:exe
if errorlevel 1 (
  echo .exe build failed. Check the messages above.
  pause
  exit /b 1
)

echo.
echo Portable .exe created at:
echo %~dp0desktop\release\Emberdune Chronicles.exe
echo.
echo You can share that single .exe file directly with friends!
pause
