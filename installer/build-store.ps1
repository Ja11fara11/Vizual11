# Packs the standalone app for the Microsoft Store. The Store signs it, so it needs no certificate.
# Name, Publisher and PublisherName are on the "Product identity" page in Partner Center.
param([string]$Name = 'Vizual11.Vizual11', [string]$Publisher = 'CN=Vizual11', [string]$PublisherName = 'Vizual11',
      [string]$Artefacts = "$env:LOCALAPPDATA\Vizual11\build\Vizual11_artefacts\Release")
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$version = [regex]::Match((Get-Content "$root\CMakeLists.txt" -Raw), 'project\(Vizual11 VERSION ([\d.]+)').Groups[1].Value
$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" | Sort-Object FullName | Select-Object -Last 1
if (-not $makeappx) { throw 'The Windows SDK was not found.' }

$work = Join-Path ([IO.Path]::GetTempPath()) "Vizual11-store-$PID"
New-Item -ItemType Directory -Force "$work\Assets", "$PSScriptRoot\output" | Out-Null
try {
    Copy-Item "$Artefacts\Standalone\Vizual11.exe", "$root\LICENSE", "$root\THIRD-PARTY.txt" $work
    $xml = (Get-Content "$PSScriptRoot\store\AppxManifest.xml" -Raw).Replace('@NAME@', $Name).Replace('@PUBLISHER@', [Security.SecurityElement]::Escape($Publisher)).Replace('@PUBLISHERNAME@', [Security.SecurityElement]::Escape($PublisherName)).Replace('@VERSION@', $version)
    [IO.File]::WriteAllText("$work\AppxManifest.xml", $xml)
    Add-Type -AssemblyName System.Drawing
    $icon = [Drawing.Image]::FromFile("$root\assets\icon.png")
    foreach ($size in @{ StoreLogo = 50; Square44 = 44; Square150 = 150 }.GetEnumerator()) {
        $picture = [Drawing.Bitmap]::new($size.Value, $size.Value)
        $g = [Drawing.Graphics]::FromImage($picture)
        $g.InterpolationMode = 'HighQualityBicubic'
        $g.DrawImage($icon, 0, 0, $size.Value, $size.Value)
        $picture.Save("$work\Assets\$($size.Key).png")
        $g.Dispose(); $picture.Dispose()
    }
    $icon.Dispose()
    $out = "$PSScriptRoot\output\Vizual11-$version-Store.msix"
    & $makeappx.FullName pack /o /d $work /p $out | Out-Null
    if ($LASTEXITCODE) { throw 'The Store package could not be built.' }
    Get-Item $out | Select-Object FullName, Length
} finally { Remove-Item -Recurse -Force $work }
