@echo off
title SIPAL AirNav - Server Pemeliharaan Peralatan CNS-ATM
cd /d "%~dp0"
:start_server
echo Menjalankan server SIPAL AirNav...
echo Tekan Ctrl+C untuk menghentikan server.
echo.
node server/index.js
if %errorlevel%==75 (
  echo.
  echo [SIPAL] Merestart server otomatis setelah update aplikasi...
  timeout /t 2 /nobreak >nul
  goto start_server
)
pause
