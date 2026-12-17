@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Humanoit - Set Up Cloth Baking
pushd "%~dp0" || exit /b 1
if not exist "bin\node.exe" goto incomplete
if not exist "companion\windows\setup.mjs" goto incomplete
echo This optional step downloads Python, NeDO cloth solvers and their dependencies.
echo It requires Git, uv and Visual Studio C++ Build Tools. See README.txt.
echo.
"%SystemRoot%\System32\choice.exe" /M "Set up cloth baking for your user account"
if not "%errorlevel%"=="1" goto cancel
if /I "%VSCMD_ARG_TGT_ARCH%"=="x64" goto install
set "vswhere=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%vswhere%" goto tools
set "vsdir="
for /f "usebackq delims=" %%i in (`"%vswhere%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "vsdir=%%i"
if not defined vsdir goto tools
call "%vsdir%\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 goto tools

:install
"bin\node.exe" "companion\windows\setup.mjs"
set "code=%errorlevel%"
pause
popd
exit /b %code%

:tools
echo Install the Desktop development with C++ workload in Visual Studio Build Tools.
goto failed
:incomplete
echo Select Extract All on the original ZIP, then run setup from the extracted folder.
:failed
pause
:cancel
popd
exit /b 1
