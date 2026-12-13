param([switch]$FullUi)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $python = Join-Path $root '.venv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $python)) { throw 'Ambiente virtual .venv nao localizado.' }
    $env:PYTHONPATH = "$root;$root\services\local-api\app;$root\packages\contracts\python"
    $temp = Join-Path ([System.IO.Path]::GetTempPath()) "etd-r09-$([guid]::NewGuid().ToString('N'))"
    Write-Host '=== 1/5: API e regressoes Python ==='
    & $python -m pytest -q "--basetemp=$temp" `
        tests/integration/test_experimental_api_r07.py `
        tests/integration/test_experimental_publication_r09.py `
        tests/security/test_f01_permissions.py `
        tests/integration/test_analysis_api_phase05.py `
        tests/integration/test_private_api.py `
        tests/unit/test_phase15_migrations.py `
        tests/unit/test_local_repositories.py
    if ($LASTEXITCODE -ne 0) { throw "Pytest falhou: $LASTEXITCODE" }
    Write-Host '=== 2/5: Politica de permissoes do Electron ==='
    node scripts/check_permissions_f01.cjs
    if ($LASTEXITCODE -ne 0) { throw "Permissoes falharam: $LASTEXITCODE" }
    Write-Host '=== 3/5: TypeScript ==='
    npm.cmd run typecheck:desktop
    if ($LASTEXITCODE -ne 0) { throw "Typecheck falhou: $LASTEXITCODE" }
    Write-Host '=== 4/5: Testes da interface ==='
    if ($FullUi) { npm.cmd --workspace @etd/desktop run test:ui }
    else { npm.cmd --workspace @etd/desktop run test:ui -- experimental-ipc-r07.test.ts experimental-panels-r07.test.tsx experimental-history-r08.test.tsx experimental-publication-r09.test.tsx redesign-model.test.tsx model-diagnostics-v23.test.tsx }
    if ($LASTEXITCODE -ne 0) { throw "Vitest falhou: $LASTEXITCODE" }
    Write-Host '=== 5/5: Build desktop ==='
    npm.cmd run build:desktop
    if ($LASTEXITCODE -ne 0) { throw "Build falhou: $LASTEXITCODE" }
    Write-Host 'VALIDACAO AUTOMATIZADA R09: OK'
} finally { Pop-Location }
