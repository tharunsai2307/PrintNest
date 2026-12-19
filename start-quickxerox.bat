@echo off
title QuickXerox Local Launcher
setlocal

cd /d "%~dp0"

echo ==================================================
echo   QuickXerox - Local Development Launcher
echo ==================================================
echo.

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

echo Building @quickxerox/shared...
call npm run build:shared
if errorlevel 1 (
  echo Failed to build shared package.
  pause
  exit /b 1
)

if not exist "apps\api\.env" (
  echo [WARNING] apps\api\.env not found. Copy .env.example to apps\api\.env with your Supabase keys.
)
if not exist "apps\web\.env" (
  echo [WARNING] apps\web\.env not found. Copy .env.example to apps\web\.env with your Supabase keys.
)

echo Starting QuickXerox API (http://localhost:4000)...
start "QuickXerox API" cmd /k "npm run dev:api"

echo Starting QuickXerox Web (http://localhost:5173)...
start "QuickXerox Web" cmd /k "npm run dev:web"

timeout /t 4 /nobreak >nul
start "" "http://localhost:5173/login"

echo.
echo QuickXerox is starting in separate windows.
echo Close those windows to stop the servers.
endlocal
