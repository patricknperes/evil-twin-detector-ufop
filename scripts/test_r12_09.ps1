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
$log=Join-Path (Split-Path -Parent $root) "ETD_R12_09_Validacao_$(Get-Date -Format 'yyyyMMdd_HHmmss').txt"
Push-Location $root
$transcript=$false
try {
    Start-Transcript -Path $log -ErrorAction Stop | Out-Null
    $transcript=$true
    $env:CI='1'
    $env:PYTHONPATH="$root;$root\services\local-api\app;$root\packages\contracts\python;$root\tests\scientific"
    Write-Host '=== 1/6: Verificacao do candidato original (fixture artificial) ==='
    & $python scripts/stage_academic_candidate.py --check "$model"
    if($LASTEXITCODE -ne 0){throw "Candidato falhou: $LASTEXITCODE"}
    Write-Host '=== 2/6: Regressoes locais direcionadas, sem dados cientificos ==='
    $temp=Join-Path ([System.IO.Path]::GetTempPath()) "etd-r12-09-$([guid]::NewGuid().ToString('N'))"
    & $python -m pytest -q "--basetemp=$temp" tests/integration/test_observation_evidence_r12.py tests/integration/test_candidate_monitor_r11.py tests/integration/test_reference_comparison_api_r11.py tests/integration/test_academic_r11.py tests/integration/test_experimental_api_r07.py
    if($LASTEXITCODE -ne 0){throw "Pytest falhou: $LASTEXITCODE"}
    Write-Host '=== 3/6: Politica de permissao Electron ==='
    node scripts/check_permissions_f01.cjs
    if($LASTEXITCODE -ne 0){throw "Permissoes falharam: $LASTEXITCODE"}
    Write-Host '=== 4/6: TypeScript ==='
    npm.cmd run typecheck:desktop
    if($LASTEXITCODE -ne 0){throw "TypeScript falhou: $LASTEXITCODE"}
    Write-Host '=== 5/6: Suite completa da interface ==='
    npm.cmd --workspace @etd/desktop run test:ui -- --reporter=dot
    if($LASTEXITCODE -ne 0){throw "Vitest falhou: $LASTEXITCODE"}
    Write-Host '=== 6/6: Build desktop ==='
    if($BuildInstaller){
        if($AllowUnsigned){$env:ETD_ALLOW_UNSIGNED_WINDOWS='1'}else{Remove-Item Env:ETD_ALLOW_UNSIGNED_WINDOWS -ErrorAction SilentlyContinue}
        & $python scripts/build_release.py --target windows --academic-candidate "$model"
        if($LASTEXITCODE -ne 0){throw "Empacotamento falhou: $LASTEXITCODE"}
        Write-Host 'R12_ACADEMIC_INSTALLER_BUILT_NOT_YET_ACCEPTED'
        Write-Host "Saida: $(Join-Path $root 'release-out\windows-academic')"
        Write-Host 'Novo instalador R12.09 inclui avaliacao de configuracao, contexto e evidencias experimentais.'
    }else{
        npm.cmd run build:desktop
        if($LASTEXITCODE -ne 0){throw "Build falhou: $LASTEXITCODE"}
    }
    Write-Host 'R12_09_VALIDACAO_AUTOMATIZADA_OK'
    Write-Host 'Aceite manual pendente; candidato continua experimental, sem aprovacao cientifica ou operacional.'
}finally{
    $env:PYTHONPATH=$oldPath
    $env:ETD_ALLOW_UNSIGNED_WINDOWS=$oldUnsigned
    $env:CI=$oldCI
    if($transcript){Stop-Transcript | Out-Null}
    Pop-Location
    Write-Host "Registro privado: $log"
}
