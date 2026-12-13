$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $env:ETD_PYTHON = (Resolve-Path '.venv\Scripts\python.exe').Path
    if (-not $env:ETD_EXPLORATORY_MODEL) {
        $env:ETD_EXPLORATORY_MODEL = Join-Path $HOME 'Documents\UFOP\TCC\Experimentos_ETD\v0.1_EDIFICIO_01_20261201_212239'
    }
    if (-not (Test-Path -LiteralPath $env:ETD_EXPLORATORY_MODEL -PathType Container)) { throw 'Diretorio do modelo v0.1 nao localizado.' }
    npm.cmd run dev:desktop
    if ($LASTEXITCODE -ne 0) { throw "Desktop falhou: $LASTEXITCODE" }
} finally { Pop-Location }
