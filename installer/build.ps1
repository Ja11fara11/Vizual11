# Packs the Release build into installer/output (needs Inno Setup 6: winget install JRSoftware.InnoSetup)
param([string]$Artefacts = "$env:LOCALAPPDATA\Vizual11\build\Vizual11_artefacts\Release")
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$version = [regex]::Match((Get-Content "$root\CMakeLists.txt" -Raw), 'project\(Vizual11 VERSION ([\d.]+)').Groups[1].Value
$iscc = "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe" |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 was not found.' }
& $iscc /Qp "/DVersion=$version" "/DArtefacts=$Artefacts" "/O$PSScriptRoot\output" "$PSScriptRoot\Vizual11.iss"
if ($LASTEXITCODE) { throw 'The installer could not be built.' }
Get-ChildItem "$PSScriptRoot\output\*$version*" | Select-Object FullName, Length
