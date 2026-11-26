@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ERRO] Node.js nao foi encontrado no PATH.
  echo Instale o Node.js 18+ em https://nodejs.org e tente novamente.
  echo.
  pause
  exit /b 1
)

echo.
echo ===============================================
echo   I.Amigo — Iniciando ambiente Localhost
echo ===============================================

if not exist ".env" (
  echo.
  echo [AVISO] Arquivo .env ainda nao existe nesta pasta.
  echo Voce pode testar agora mesmo de 2 jeitos:
  echo   1^) Na tela que vai abrir, clique em "Conectar API" ^> aba "Localhost" e cole sua API Key.
  echo   2^) Ou copie ".env.example" para ".env" e coloque GEMINI_API_KEY=...
  echo.
)

set "LOCAL_PORT=4321"
start "" "http://localhost:%LOCAL_PORT%"
node dev-server.js

if errorlevel 1 (
  echo.
  echo O servidor local encerrou com erro.
  pause
)
