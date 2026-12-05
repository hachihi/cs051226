@echo off
chcp 65001 >nul
title AHIHI - Dong goi 1 file Portable EXE (Electron)
cd /d "%~dp0client"

where node >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Tai tai https://nodejs.org
  pause
  exit /b 1
)

echo Dang dong goi ban Electron Portable 1 file .exe...
echo.
if not exist "node_modules" (
  call npm install
  if errorlevel 1 (
    echo.
    echo [LOI] Cai dat dependencies that bai!
    pause
    exit /b 1
  )
)
call npm run dist:portable
if errorlevel 1 (
  echo.
  echo [LOI] Dong goi ban Electron Portable that bai! Hay xem thong bao loi o tren.
  pause
  exit /b 1
)

echo.
echo Xong. File game duy nhat nam tai:
echo client\release\AHIHI-CS-Portable.exe
pause
