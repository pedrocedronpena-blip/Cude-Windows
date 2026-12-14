@echo off
chcp 65001 >nul
title Cude
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo No tienes Node.js instalado.
  echo Instalalo desde https://nodejs.org ^(version LTS^) y vuelve a abrir este archivo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Primera vez: instalando lo que Cude necesita, un momento...
  call npm install
  if errorlevel 1 (
    echo Algo fallo al instalar. Revisa tu conexion y vuelve a intentarlo.
    pause
    exit /b 1
  )
)
echo Abriendo Cude...
call npm start
