@echo off
setlocal
set "PI_GUI_LOCAL_ONLY=1"
if /I "%~1"=="--full" set "PI_GUI_LOCAL_ONLY=0"
set "PI_GUI_ROOT=%~dp0"
set "PI_GUI_DESKTOP=%PI_GUI_ROOT%apps\desktop"
set "PI_GUI_ELECTRON=%PI_GUI_ROOT%node_modules\electron\dist\electron.exe"

if not exist "%PI_GUI_ELECTRON%" (
    echo Electron is missing. Run pnpm install in "%PI_GUI_ROOT%" first.
    pause
    exit /b 1
)

if not exist "%PI_GUI_DESKTOP%\out\main\main.js" (
    pushd "%PI_GUI_ROOT%" || exit /b 1
    call pnpm --filter @pi-gui/desktop run build
    if errorlevel 1 (
        popd
        pause
        exit /b 1
    )
    popd
)

start "Pi GUI" /D "%PI_GUI_DESKTOP%" "%PI_GUI_ELECTRON%" .
exit /b %errorlevel%
