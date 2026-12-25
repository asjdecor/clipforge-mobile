@echo off
set ELECTRON_RUN_AS_NODE=
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Instalando o ClipForge pela primeira vez...
  call npm.cmd install
  if errorlevel 1 (
    echo A instalacao falhou. Confira se o Node.js e a internet estao disponiveis.
    pause
    exit /b 1
  )
)
start "" "node_modules\electron\dist\electron.exe" .
