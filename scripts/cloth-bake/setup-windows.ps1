# For source checkouts. The portable distribution has its own launcher.
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') {
    throw 'Use this setup on Windows.'
}
if ($env:VSCMD_ARG_TGT_ARCH -ne 'x64') {
    throw 'Run this script from an x64 Visual Studio Developer PowerShell with Desktop development with C++ installed.'
}
& node.exe (Join-Path $PSScriptRoot '..\..\companion\windows\setup.mjs')
if ($LASTEXITCODE -ne 0) {
    throw 'Windows cloth setup failed. Review the errors above.'
}
