@echo off
setlocal
set "ROOT_DIR=%~dp0"
set "APP_FILE=%ROOT_DIR%dist\index.html"
set "SERVER_SCRIPT=%ROOT_DIR%tools\server.js"

if not exist "%APP_FILE%" (
  echo Recipe Generator could not find:
  echo %APP_FILE%
  echo.
  pause
  exit /b 1
)

where node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  if exist "%SERVER_SCRIPT%" (
    netstat -ano | findstr /R /C:":3000 .*LISTENING" >nul 2>nul
    if %ERRORLEVEL% NEQ 0 (
      start "Recipe Generator Server" /min cmd /c "cd /d ""%ROOT_DIR%"" && node tools/server.js"
      timeout /t 1 /nobreak >nul
    )
    start "" "http://localhost:3000"
    endlocal
    exit /b 0
  )
)

start "Recipe Generator" "%APP_FILE%"
endlocal
