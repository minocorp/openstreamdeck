# Builds OpenStreamDeck.exe and packs target\OpenStreamDeck-<version>-<arch>-setup.exe with Inno Setup.
param(
    [ValidateSet("x64", "arm64")]
    [string]$Arch = "x64"
)

$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

if (-not (Test-Path "editor\dist\index.html")) {
    throw "editor\dist\index.html is missing; run 'mise run desktop:editor' first."
}

$target = if ($Arch -eq "arm64") { "aarch64-pc-windows-msvc" } else { "x86_64-pc-windows-msvc" }
$pkgid = (cargo pkgid)
$version = ($pkgid -split '[#@]')[-1].Trim()

cargo build --release --target $target
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$exe = Join-Path "target" "$target\release\openstreamdeck.exe"
if (-not (Test-Path $exe)) {
    throw "Expected binary at $exe"
}

node scripts\notices.mjs target\THIRD_PARTY_NOTICES.txt $target
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$iscc = Get-Command iscc -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
if (-not $iscc) {
    $candidates = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
    )
    $iscc = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $iscc) {
    throw "Inno Setup 6 (ISCC.exe) was not found."
}

& $iscc `
    "/DAppVersion=$version" `
    "/DAppArch=$Arch" `
    "/DSourceExe=..\target\$target\release\openstreamdeck.exe" `
    "windows\installer.iss"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$setup = "target\OpenStreamDeck-$version-$Arch-setup.exe"
Write-Output $setup
