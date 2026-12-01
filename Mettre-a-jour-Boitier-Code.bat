@echo off
chcp 65001 >nul
title Boitier Code - Mise a jour
cd /d "%~dp0"

echo.
echo   ==========================================
echo     BOITIER CODE - Mise a jour
echo   ==========================================
echo.

where git >nul 2>nul
if errorlevel 1 (
  echo Git est introuvable sur ce PC. Verifiez l'installation de Git.
  pause
  exit /b 1
)

echo Telechargement de la derniere version...
echo.
call git pull
if errorlevel 1 (
  echo.
  echo Le telechargement a echoue.
  echo Verifiez votre connexion internet, ou que vous n'avez pas modifie des fichiers.
  pause
  exit /b 1
)

echo.
echo Installation / verification des composants...
call npm install --legacy-peer-deps --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo L'installation a echoue. Copiez le message d'erreur et demandez de l'aide.
  pause
  exit /b 1
)

echo.
echo Compilation de la nouvelle version, patience...
call npm run build
if errorlevel 1 (
  echo.
  echo La compilation a echoue. Copiez le message d'erreur et demandez de l'aide.
  pause
  exit /b 1
)

echo.
echo ==========================================
echo   Mise a jour terminee avec succes !
echo   Double-cliquez sur Demarrer-Boitier-Code.bat
echo   pour lancer l'application.
echo ==========================================
echo.
pause
