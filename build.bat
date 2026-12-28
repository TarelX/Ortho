@echo off
cd /d "%~dp0"
if exist "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat" (
    call "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul
) else if exist "C:\Program Files\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" (
    call "C:\Program Files\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul
) else if exist "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" (
    call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul
)
if "%TAURI_SIGNING_PRIVATE_KEY%"=="" (
    if exist "%USERPROFILE%\.tauri\ortho.key" (
        set "TAURI_SIGNING_PRIVATE_KEY=%USERPROFILE%\.tauri\ortho.key"
        echo Loaded updater signing key: %USERPROFILE%\.tauri\ortho.key
    ) else (
        echo [WARN] Updater signing key not found at %USERPROFILE%\.tauri\ortho.key
    )
)
echo Building Ortho Windows installer and .sig signature...
npm run tauri build
