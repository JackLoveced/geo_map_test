@echo off
setlocal EnableExtensions EnableDelayedExpansion
title Shanhe GEO WebGIS - Launcher
cd /d "%~dp0"

set "APP_DIR=%~dp0"
set "PORT=8787"
set "URL=http://127.0.0.1:%PORT%"
set "HEALTH=%URL%/api/health"
set "NODE_DIR="

if /i "%~1"=="stop" goto :stop

echo.
echo   ==================================================
echo      Shanhe GEO - WebGIS Workbench Launcher
echo   ==================================================
echo.

rem ---- 1. Open the browser directly if the service is already up ----
curl -s -f -m 2 -o nul "%HEALTH%" >nul 2>nul
if not errorlevel 1 (
  echo   [info] Service already running. Opening browser...
  goto :open
)

rem ---- 2. Locate Node.js: NODE_EXE env var, PATH, then common install dirs ----
call :find_node
if not defined NODE_EXE (
  echo   [error] Node.js was not found.
  echo           Install Node.js 18+, or set NODE_EXE to the full path of node.exe and retry.
  echo.
  pause
  exit /b 1
)
echo   [info] Node: !NODE_EXE!

rem ---- 3. Install dependencies / build frontend on first run ----
if not exist "!APP_DIR!node_modules\vite\bin\vite.js" (
  echo   [setup] Dependencies not found. Running npm install, please wait...
  pushd "!APP_DIR!"
  "!NODE_EXE!" "!NODE_DIR!\node_modules\npm\bin\npm-cli.js" install --no-audit --no-fund
  popd
)
if not exist "!APP_DIR!dist\index.html" (
  echo   [build] Build output not found. Running npm run build...
  pushd "!APP_DIR!"
  "!NODE_EXE!" "!NODE_DIR!\node_modules\npm\bin\npm-cli.js" run build
  popd
  if not exist "!APP_DIR!dist\index.html" (
    echo   [error] Frontend build failed. See the log above.
    echo.
    pause
    exit /b 1
  )
)

rem ---- 4. Start the server in the background (hidden window, survives this window closing) ----
if not exist "!APP_DIR!data" mkdir "!APP_DIR!data"
echo   [start] Starting local service in the background...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath $env:NODE_EXE -ArgumentList 'server/index.js' -WorkingDirectory $env:APP_DIR -WindowStyle Hidden -RedirectStandardOutput (Join-Path $env:APP_DIR 'data\server.log') -RedirectStandardError (Join-Path $env:APP_DIR 'data\server.err.log')"

rem ---- 5. Wait for the health check (about 20 seconds at most) ----
set /a tries=0
:wait
curl -s -f -m 1 -o nul "%HEALTH%" >nul 2>nul
if not errorlevel 1 goto :ready
set /a tries+=1
if !tries! GEQ 20 goto :failed
ping -n 2 127.0.0.1 >nul
goto :wait

:failed
echo.
echo   [error] The local service did not become healthy in time.
if exist "!APP_DIR!data\server.err.log" (
  echo   ----- server.err.log -----
  type "!APP_DIR!data\server.err.log"
  echo   --------------------------
)
echo   Try again later, or run manually: npm start
echo.
pause
exit /b 1

:ready
echo   [ready] Local service is up: %URL%
echo.

:open
start "" "%URL%"
echo   [open] Opened the workbench in your default browser.
echo          Demo account: demo (use the one-click login button in the sign-in dialog)
echo.
echo   The service keeps running in the background; this window will close in 3 seconds.
echo   To stop the service, run: start-webgis.bat stop
ping -n 4 127.0.0.1 >nul
exit /b 0

rem ==================================================
rem  Stop the service: start-webgis.bat stop
rem ==================================================
:stop
echo.
echo   Stopping Shanhe GEO local service...
powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort %PORT% -State Listen -ErrorAction SilentlyContinue; if ($c) { $c | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue; Write-Host ('  Stopped process PID ' + $_) } } else { Write-Host '  The local service is not running.' }"
echo.
pause
exit /b 0

rem ==================================================
rem  Locate Node.js: NODE_EXE env var -> PATH -> common install locations
rem ==================================================
:find_node
if defined NODE_EXE if not exist "%NODE_EXE%" set "NODE_EXE="
if not defined NODE_EXE for %%i in (node.exe) do if not defined NODE_EXE set "NODE_EXE=%%~$PATH:i"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE if defined NVM_SYMLINK if exist "%NVM_SYMLINK%\node.exe" set "NODE_EXE=%NVM_SYMLINK%\node.exe"
if not defined NODE_EXE if exist "%APPDATA%\nvm\current\node.exe" set "NODE_EXE=%APPDATA%\nvm\current\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Volta\bin\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Volta\bin\node.exe"
if not defined NODE_EXE if exist "%USERPROFILE%\scoop\apps\nodejs\current\node.exe" set "NODE_EXE=%USERPROFILE%\scoop\apps\nodejs\current\node.exe"
if not defined NODE_EXE if exist "%USERPROFILE%\scoop\apps\nodejs-lts\current\node.exe" set "NODE_EXE=%USERPROFILE%\scoop\apps\nodejs-lts\current\node.exe"
if defined NODE_EXE for %%f in ("!NODE_EXE!") do set "NODE_DIR=%%~dpf"
if defined NODE_DIR if "!NODE_DIR:~-1!"=="\" set "NODE_DIR=!NODE_DIR:~0,-1!"
exit /b 0
