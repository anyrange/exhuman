@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Humanoit Companion
pushd "%~dp0" || exit /b 1
if not exist "bin\node.exe" goto incomplete
if not exist "companion\main.mjs" goto incomplete
echo Leave this window open while using Humanoit Companion.
echo To stop, press Ctrl+C or close this window.
echo.
"bin\node.exe" "companion\main.mjs"
set "code=%errorlevel%"
if not "%code%"=="0" pause
popd
exit /b %code%

:incomplete
echo Select Extract All on the original ZIP, then start from the extracted folder.
pause
popd
exit /b 1
