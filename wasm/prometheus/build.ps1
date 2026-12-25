# Builds the browser version of PROMETHEUS from ..\..\..\Boss and puts it on the site.
#   rustup target add wasm32-unknown-unknown   (once)
#   .\build.ps1
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    cargo build --release --target wasm32-unknown-unknown -p prometheus -p prometheus-audio
    if ($LASTEXITCODE) { throw 'The build failed.' }
    $from = 'target\wasm32-unknown-unknown\release'
    $to = '..\..\projects\prometheus\play'
    Copy-Item "$from\prometheus.wasm" "$to\prometheus.wasm"
    Copy-Item "$from\prometheus_audio.wasm" "$to\prometheus-audio.wasm"
    Get-ChildItem "$to\*.wasm" | Select-Object Name, Length
} finally { Pop-Location }
