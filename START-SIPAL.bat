@echo off
title SIPAL AirNav - Server Pemeliharaan Peralatan CNS-ATM
cd /d "%~dp0"
echo Menjalankan server SIPAL AirNav...
echo Tekan Ctrl+C untuk menghentikan server.
echo.
node server/index.js
pause
