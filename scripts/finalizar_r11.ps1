param(
    [Parameter(Mandatory=$true)][string]$ModelDirectory,
    [switch]$BuildInstaller,
    [switch]$AllowUnsigned
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw 'Ambiente .venv nao localizado.' }
if ($AllowUnsigned -and -not $BuildInstaller) { throw 'AllowUnsigned requer BuildInstaller.' }
$model = (Resolve-Path -LiteralPath $ModelDirectory).Path
$oldPath=$env:PYTHONPATH
$oldUnsigned=$env:ETD_ALLOW_UNSIGNED_WINDOWS
$oldCI=$env:CI
$log=Join-Path (Split-Path -Parent $root) "ETD_R11_Validacao_$(Get-Date -Format 'yyyyMMdd_HHmmss').txt"
Push-Location $root
$transcript=$false
try {
    Start-Transcript -Path $log -ErrorAction Stop | Out-Null
    $transcript=$true
    $env:CI='1'
    $env:PYTHONPATH="$root;$root\services\local-api\app;$root\packages\contracts\python;$root\tests\scientific"
    Write-Host '=== 1/7: Candidato original e inferencia sobre vetor artificial ==='
    & $python scripts/stage_academic_candidate.py --check "$model"
    if($LASTEXITCODE -ne 0){throw "Candidato falhou: $LASTEXITCODE"}
    Write-Host '=== 2/7: Regressoes Python (sem suite remota Supabase) ==='
    $temp=Join-Path ([System.IO.Path]::GetTempPath()) "etd-r11-final-$([guid]::NewGuid().ToString('N'))"
    & $python -m pytest -q "--basetemp=$temp" --ignore=tests/integration/test_supabase_admin_phase09.py
    if($LASTEXITCODE -ne 0){throw "Pytest falhou: $LASTEXITCODE"}
    Write-Host '=== 3/7: Politica Electron ==='
    node scripts/check_permissions_f01.cjs
    if($LASTEXITCODE -ne 0){throw "Permissoes falharam: $LASTEXITCODE"}
    Write-Host '=== 4/7: TypeScript ==='
    npm.cmd run typecheck:desktop
    if($LASTEXITCODE -ne 0){throw "TypeScript falhou: $LASTEXITCODE"}
    Write-Host '=== 5/7: Interface ==='
    npm.cmd --workspace @etd/desktop run test:ui -- --reporter=dot
    if($LASTEXITCODE -ne 0){throw "Vitest falhou: $LASTEXITCODE"}
    Write-Host '=== 6/7: Smoke HTTP temporario ==='
    & $python scripts/phase15_smoke_local.py
    if($LASTEXITCODE -ne 0){throw "Smoke falhou: $LASTEXITCODE"}
    Write-Host '=== 7/7: Build e preparacao do instalador ==='
    if($BuildInstaller){
        if($AllowUnsigned){$env:ETD_ALLOW_UNSIGNED_WINDOWS='1'}else{Remove-Item Env:ETD_ALLOW_UNSIGNED_WINDOWS -ErrorAction SilentlyContinue}
        & $python scripts/build_release.py --target windows --academic-candidate "$model"
        if($LASTEXITCODE -ne 0){throw "Empacotamento falhou: $LASTEXITCODE"}
        Write-Host 'R11_ACADEMIC_INSTALLER_BUILT_NOT_YET_ACCEPTED'
        Write-Host "Saida: $(Join-Path $root 'release-out\windows-academic')"
    }else{
        npm.cmd run build:desktop
        if($LASTEXITCODE -ne 0){throw "Build falhou: $LASTEXITCODE"}
        Write-Host 'R11_SOURCE_BUILD_OK - INSTALLER_NOT_REQUESTED'
    }
    Write-Host 'R11_VALIDACAO_AUTOMATIZADA_OK'
    Write-Host 'Aceite manual e aprovacao cientifica continuam pendentes.'
}finally{
    $env:PYTHONPATH=$oldPath
    $env:ETD_ALLOW_UNSIGNED_WINDOWS=$oldUnsigned
    $env:CI=$oldCI
    if($transcript){Stop-Transcript | Out-Null}
    Pop-Location
    Write-Host "Registro privado: $log"
}
