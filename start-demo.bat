@echo off
chcp 65001 >nul
cd /d "%~dp0web"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 LTS를 설치한 뒤 다시 실행해 주세요. https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules\.bin\vite.cmd (
  call npm ci
  if errorlevel 1 (
    echo 패키지 설치에 실패했습니다. 인터넷 연결을 확인해 주세요.
    pause
    exit /b 1
  )
)
call npm run dev:demo -- --open
pause
