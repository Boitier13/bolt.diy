@echo off
chcp 65001 >nul
title Boitier Code
cd /d "%~dp0"

echo.
echo   ==========================================
echo        BOITIER CODE - Demarrage
echo   ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est introuvable sur ce PC.
  echo Installez-le depuis https://nodejs.org puis relancez ce fichier.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Premier demarrage : installation des composants de l'application.
  echo Cela peut prendre plusieurs minutes, patience...
  echo.
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo L'installation a echoue. Verifiez votre connexion internet.
    pause
    exit /b 1
  )
)

if not exist "build\server\index.js" (
  echo Compilation de l'application, cela peut prendre quelques minutes...
  echo.
  call npm run build
  if errorlevel 1 (
    echo.
    echo La compilation a echoue. Copiez le message d'erreur et demandez de l'aide.
    pause
    exit /b 1
  )
)

echo Lancement de Boitier Code sur http://localhost:5173
echo Le navigateur va s'ouvrir automatiquement.
echo.
echo NE FERMEZ PAS CETTE FENETRE : elle fait tourner l'application.
echo Pour arreter Boitier Code : appuyez sur Ctrl+C, ou fermez cette fenetre.
echo.

start "" /b cmd /c "timeout /t 6 >nul & start http://localhost:5173"
call npm run start:node

echo.
echo Boitier Code s'est arrete.
pause
