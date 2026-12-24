# Installs a packed OpenStreamDeck, installs it again over the running app and uninstalls it while it runs, checking that
# it serves phones in between. Run it on a machine without the app.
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

# A silent install starts the app itself.
function Wait-ForApp {
    for ($second = 0; $second -lt 60; $second++) {
        Start-Sleep 1
        $listening = Get-NetTCPConnection -State Listen -LocalPort 33250 -ErrorAction SilentlyContinue
        if ($listening) { return $listening[0].OwningProcess }
    }
    if (Test-Path $log) { Get-Content $log }
    throw "OpenStreamDeck did not start serving phones"
}

if (Test-Path $folder) { throw "OpenStreamDeck is already installed in $folder" }
Invoke-Silently $Setup
$first = Wait-ForApp
# tao panics, harmlessly, when Windows ends the app while its first window is still opening.
Start-Sleep 10
Invoke-Silently $Setup
if ((Wait-ForApp) -eq $first) { throw "Installing over the running app did not replace it" }

Get-Content $log
if (Select-String -Path $log -Pattern " ERROR " -Quiet) { throw "OpenStreamDeck logged an error" }

Invoke-Silently "$folder\unins000.exe"
if (Get-Process OpenStreamDeck -ErrorAction SilentlyContinue) { throw "The uninstaller left the app running" }
if (Test-Path "$folder\OpenStreamDeck.exe") { throw "The uninstaller left the app behind" }
