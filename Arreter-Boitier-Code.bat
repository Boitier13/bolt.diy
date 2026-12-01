@echo off
chcp 65001 >nul
title Boitier Code - Arret
setlocal

echo.
echo   Arret de Boitier Code (port 5173)...
echo.

set FOUND=0
for /f "tokens=5" %%A in ('netstat -aon ^| findstr ":5173" ^| findstr LISTENING') do (
  echo Arret du processus %%A...
  taskkill /F /PID %%A >nul 2>&1
  set FOUND=1
)

if "%FOUND%"=="0" (
  echo Aucune application n'ecoute sur le port 5173.
  echo Peut-etre que Boitier Code est deja arrete.
) else (
  echo Boitier Code est arrete.
)
echo.
timeout /t 4 >nul
