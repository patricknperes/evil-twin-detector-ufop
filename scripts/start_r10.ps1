param([Parameter(Mandatory=$true)][string]$ModelDirectory)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$previous = $env:ETD_R10_CANDIDATE_MODEL
try {
    $env:ETD_PYTHON = (Resolve-Path '.venv\Scripts\python.exe').Path
    $env:ETD_R10_CANDIDATE_MODEL = (Resolve-Path -LiteralPath $ModelDirectory).Path
    npm.cmd run dev:desktop
    if ($LASTEXITCODE -ne 0) { throw "Desktop falhou: $LASTEXITCODE" }
} finally {
    $env:ETD_R10_CANDIDATE_MODEL = $previous
    Pop-Location
}
