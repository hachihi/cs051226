@echo off
chcp 65001 >nul
title AHIHI - Dong goi 1 file EXE duy nhat
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Tai tai https://nodejs.org
  pause
  exit /b 1
)

where bun >nul 2>nul
if errorlevel 1 (
  echo Chua cai Bun. Dang cai Bun hoac chay build-installer.bat...
  powershell -NoProfile -Command "irm https://bun.sh/install.ps1 | iex"
  set "PATH=%USERPROFILE%\.bun\bin;%PATH%"
)

if not exist "node_modules" (
  call npm install
  if errorlevel 1 (
    echo.
    echo [LOI] Cai dat dependencies that bai!
    pause
    exit /b 1
  )
)
call node tools/build-single-exe.mjs --win
if errorlevel 1 (
  echo.
  echo [LOI] Dong goi file EXE that bai! Hay xem thong bao loi o tren.
  pause
  exit /b 1
)

echo.
echo Xong! File game duy nhat nam tai:
echo release\AHIHI-CS.exe
pause
