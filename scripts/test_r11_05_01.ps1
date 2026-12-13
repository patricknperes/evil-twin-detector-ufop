$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
$previousPythonPath = $env:PYTHONPATH
try {
    $python = Join-Path $root '.venv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $python)) { throw 'Ambiente virtual .venv nao localizado.' }
    $env:PYTHONPATH = "$root;$root\services\local-api\app;$root\packages\contracts\python;$root\tests\scientific"
    $temp = Join-Path ([System.IO.Path]::GetTempPath()) "etd-r11-05-01-$([guid]::NewGuid().ToString('N'))"
    Write-Host '=== 1/6: API e regressoes Python (sem suite remota Supabase) ==='
    & $python -m pytest -q "--basetemp=$temp" --ignore=tests/integration/test_supabase_admin_phase09.py
    if ($LASTEXITCODE -ne 0) { throw "Pytest falhou: $LASTEXITCODE" }
    Write-Host '=== 2/6: Politica de permissoes ==='
    node scripts/check_permissions_f01.cjs
    if ($LASTEXITCODE -ne 0) { throw "Permissoes falharam: $LASTEXITCODE" }
    Write-Host '=== 3/6: TypeScript ==='
    npm.cmd run typecheck:desktop
    if ($LASTEXITCODE -ne 0) { throw "Typecheck falhou: $LASTEXITCODE" }
    Write-Host '=== 4/6: Testes da interface ==='
    npm.cmd --workspace @etd/desktop run test:ui
    if ($LASTEXITCODE -ne 0) { throw "Vitest falhou: $LASTEXITCODE" }
    Write-Host '=== 5/6: Build desktop ==='
    npm.cmd run build:desktop
    if ($LASTEXITCODE -ne 0) { throw "Build falhou: $LASTEXITCODE" }
    Write-Host '=== 6/6: Smoke HTTP local temporario ==='
    & $python scripts/phase15_smoke_local.py
    if ($LASTEXITCODE -ne 0) { throw "Smoke falhou: $LASTEXITCODE" }
    Write-Host 'VALIDACAO AUTOMATIZADA R11.05.01: OK'
} finally {
    $env:PYTHONPATH = $previousPythonPath
    Pop-Location
}
