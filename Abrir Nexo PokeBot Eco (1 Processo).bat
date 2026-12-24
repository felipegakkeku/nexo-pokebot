@echo off
title Nexo PokeBot Eco (1 Processo · 4 Contas Headless + /hunt)
cd /d "%~dp0"
echo Iniciando Nexo PokeBot Eco em 1 unico processo Node (sem abrir o jogo)...
echo.
set "NEXO_NODE=node"
where node >nul 2>nul || set "NEXO_NODE=%~dp0node_modules\electron\dist\Nexo PokeBot.exe"
rem Sem Node instalado, o proprio programa faz o papel dele
if not "%NEXO_NODE%"=="node" set "ELECTRON_RUN_AS_NODE=1"
"%NEXO_NODE%" --max-old-space-size=192 src/headless/multi-daemon.mjs
if errorlevel 1 (
  echo.
  echo Falha ao iniciar Nexo PokeBot Eco. Faltam arquivos do programa: baixe de novo em Releases.
  pause
)
