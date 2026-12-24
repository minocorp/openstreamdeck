# Installs a packed OpenStreamDeck, waits until it serves phones and uninstalls it. Run it on a machine without the app.
param(
    [Parameter(Mandatory)]
    [string]$Setup
)

$ErrorActionPreference = "Stop"
$folder = "$env:LOCALAPPDATA\Programs\OpenStreamDeck"
$log = "$env:APPDATA\OpenStreamDeck\openstreamdeck.log"
$silent = "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"

function Invoke-Silently($program) {
    # -Wait would also wait for the app that the installer starts.
    $process = Start-Process $program -ArgumentList $silent -PassThru
    $null = $process.Handle
    if (-not $process.WaitForExit(120000)) { throw "$program did not finish" }
    if ($process.ExitCode -ne 0) { throw "$program exited with $($process.ExitCode)" }
}

if (Test-Path $folder) { throw "OpenStreamDeck is already installed in $folder" }
Invoke-Silently $Setup

# A silent install starts the app itself.
$listening = $null
for ($second = 0; $second -lt 60 -and -not $listening; $second++) {
    Start-Sleep 1
    $listening = Get-NetTCPConnection -State Listen -LocalPort 33250 -ErrorAction SilentlyContinue
}
if (Test-Path $log) { Get-Content $log }
if (-not $listening) { throw "OpenStreamDeck did not start serving phones" }
if (Select-String -Path $log -Pattern " ERROR " -Quiet) { throw "OpenStreamDeck logged an error" }

Stop-Process -Name OpenStreamDeck
Wait-Process -Name OpenStreamDeck -ErrorAction SilentlyContinue
Invoke-Silently "$folder\unins000.exe"
if (Test-Path "$folder\OpenStreamDeck.exe") { throw "The uninstaller left the app behind" }
