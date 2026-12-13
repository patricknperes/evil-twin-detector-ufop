param(
    [Parameter(Mandatory=$true)][string]$ModelDirectory,
    [string]$R14Report = (Join-Path $HOME 'Downloads\ETD_R14_04_Resultado_20261205_223640.json'),
    [switch]$BuildInstaller,
    [switch]$ReproduceCaptures,
    [string]$DatasetZip = (Join-Path $HOME 'Downloads\WPA3 Attacks Dataset.zip')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw 'Ambiente .venv nao localizado.' }
if($BuildInstaller -and -not ($env:CSC_LINK -and $env:CSC_KEY_PASSWORD)){throw 'Instalador requer certificado de assinatura confiavel. Nao altere as protecoes do Windows.'}
$model = (Resolve-Path -LiteralPath $ModelDirectory).Path
$oldPath=$env:PYTHONPATH
$oldUnsigned=$env:ETD_ALLOW_UNSIGNED_WINDOWS
$oldCI=$env:CI
$stamp=Get-Date -Format 'yyyyMMdd_HHmmss_fff'
$log=Join-Path $HOME "Downloads\ETD_R15_Validacao_$stamp.txt"
$comparison=Join-Path $HOME "Downloads\ETD_R15_Comparacao_$stamp.json"
$report=(Resolve-Path -LiteralPath $R14Report).Path
Push-Location $root
$transcript=$false
try {
    Start-Transcript -Path $log -ErrorAction Stop | Out-Null
    $transcript=$true
    $env:CI='1'
    $env:PYTHONPATH="$root;$root\services\local-api\app;$root\packages\contracts\python;$root\tests\scientific"
    Write-Host '=== R15: Integridade das fontes originais e faixa adicional ==='
    & $python -c "import sys,pathlib;sys.path.insert(0,'scripts');import r14_reproduce;r14_reproduce.pin_sources(pathlib.Path.cwd());print('R15_ORIGINAL_SOURCES_OK')"
    if($LASTEXITCODE -ne 0){throw 'Fontes originais divergentes'}
    & $python scripts/check_r15_calibration.py
    if($LASTEXITCODE -ne 0){throw 'Testes artificiais de calibracao falharam'}
    & $python scripts/calibrate_r15.py --verify
    if($LASTEXITCODE -ne 0){throw 'Politica R15 divergente'}
    if($ReproduceCaptures){
        Write-Host '=== R14: Reproducao opcional a partir dos PCAPs ==='
        $archive=(Resolve-Path -LiteralPath $DatasetZip).Path
        $folder=Split-Path -Parent $archive
        $before=@(Get-ChildItem -LiteralPath $folder -Filter 'ETD_R14_04_Resultado_*.json' | ForEach-Object {$_.FullName})
        & $python scripts/r14_reproduce.py --zip "$archive" --model "$model" --project "$root"
        if($LASTEXITCODE -ne 0){throw 'Reproducao R14 falhou'}
        $fresh=@(Get-ChildItem -LiteralPath $folder -Filter 'ETD_R14_04_Resultado_*.json' | Where-Object {$_.FullName -notin $before})
        if($fresh.Count -ne 1){throw 'Relatorio R14 novo nao identificado unicamente'}
        if((Get-FileHash -Algorithm SHA256 -LiteralPath $fresh[0].FullName).Hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $report).Hash){throw 'Reproducao R14 difere byte a byte; preservar ambos para revisao'}
    }
    & node scripts/check_r15.cjs "$report" "$comparison"
    if($LASTEXITCODE -ne 0){throw 'Cenarios ou replay R15 falharam'}
    Write-Host "Comparacao R15: $comparison"
    Write-Host '=== 1/6: Verificacao do candidato original (fixture artificial) ==='
    & $python scripts/stage_academic_candidate.py --check "$model"
    if($LASTEXITCODE -ne 0){throw "Candidato falhou: $LASTEXITCODE"}
    Write-Host '=== 2/6: Regressoes locais direcionadas, sem dados cientificos ==='
    $temp=Join-Path ([System.IO.Path]::GetTempPath()) "etd-r13-$([guid]::NewGuid().ToString('N'))"
    & $python -m pytest -q "--basetemp=$temp" tests/integration/test_candidate_page_r13_01.py tests/integration/test_correlation_r13.py tests/unit/test_radio_signature_r13.py tests/unit/test_native_collector_parsers.py tests/integration/test_desktop_ui_phase06.py tests/security/test_f05_isolation.py tests/integration/test_observation_evidence_r12.py tests/integration/test_candidate_monitor_r11.py tests/integration/test_reference_comparison_api_r11.py tests/integration/test_academic_r11.py tests/integration/test_experimental_api_r07.py
    if($LASTEXITCODE -ne 0){throw "Pytest falhou: $LASTEXITCODE"}
    Write-Host '=== 3/6: Politica de permissao Electron ==='
    node scripts/check_permissions_f01.cjs
    if($LASTEXITCODE -ne 0){throw "Permissoes falharam: $LASTEXITCODE"}
    $scenarioReport = [System.IO.Path]::ChangeExtension($log, '.cenarios.json')
    node scripts/check_r13_scenarios.cjs "$scenarioReport"
    if($LASTEXITCODE -ne 0){throw "Cenarios R13 falharam: $LASTEXITCODE"}
    Write-Host "Cenarios artificiais: $scenarioReport"
    Write-Host '=== 4/6: TypeScript ==='
    npm.cmd run typecheck:desktop
    if($LASTEXITCODE -ne 0){throw "TypeScript falhou: $LASTEXITCODE"}
    Write-Host '=== 5/6: Suite completa da interface ==='
    npm.cmd --workspace @etd/desktop run test:ui -- --reporter=dot
    if($LASTEXITCODE -ne 0){throw "Vitest falhou: $LASTEXITCODE"}
    Write-Host '=== 6/6: Build desktop ==='
    if($BuildInstaller){
        Remove-Item Env:ETD_ALLOW_UNSIGNED_WINDOWS -ErrorAction SilentlyContinue
        & $python scripts/build_release.py --target windows --academic-candidate "$model"
        if($LASTEXITCODE -ne 0){throw "Empacotamento falhou: $LASTEXITCODE"}
        Write-Host 'R15_ACADEMIC_INSTALLER_BUILT_NOT_YET_ACCEPTED'
        Write-Host "Saida: $(Join-Path $root 'release-out\windows-academic')"
        Write-Host 'Instalador R15 inclui camada de indicacao e politica de atencao verificada.'
    }else{
        npm.cmd run build:desktop
        if($LASTEXITCODE -ne 0){throw "Build falhou: $LASTEXITCODE"}
    }
    Write-Host 'R15_VALIDACAO_AUTOMATIZADA_OK_NOT_SCIENTIFIC_APPROVAL'
    Write-Host 'Aceite manual pendente; a R14 foi reutilizada, nao e validacao independente da R15. Modelo continua experimental.'
}finally{
    $env:PYTHONPATH=$oldPath
    $env:ETD_ALLOW_UNSIGNED_WINDOWS=$oldUnsigned
    $env:CI=$oldCI
    if($transcript){Stop-Transcript | Out-Null}
    Pop-Location
    Write-Host "Registro privado: $log"
}
