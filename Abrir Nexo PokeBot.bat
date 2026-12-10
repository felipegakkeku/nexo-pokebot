@echo off
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" if not exist "node_modules\electron\dist\Nexo PokeBot.exe" (
  echo Instalando dependencias do Nexo PokeBot...
  call npm.cmd ci
  if errorlevel 1 (
    echo Nao foi possivel instalar o Nexo PokeBot. Confira se o Node.js 24 LTS esta instalado.
    pause
    exit /b 1
  )
)
if exist "src\desktop\brand-runtime.mjs" if exist "node_modules\resedit" (
  where node >nul 2>&1
  if not errorlevel 1 (
    node "src\desktop\brand-runtime.mjs" >nul 2>&1
  )
)
if exist "node_modules\electron\dist\Nexo PokeBot.exe" (
  start "" "node_modules\electron\dist\Nexo PokeBot.exe" "src\electron\main.mjs"
  exit /b 0
)
start "" "node_modules\electron\dist\electron.exe" "src\electron\main.mjs"
