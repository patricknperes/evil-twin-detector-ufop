$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $python = Join-Path $root '.venv\Scripts\python.exe'
    $env:PYTHONPATH = "$root;$root\services\local-api\app;$root\packages\contracts\python"
    Write-Host '=== R10: testes cientificos ==='
    & $python -m unittest discover -s tests/scientific -p 'test_r10*.py' -v
    if ($LASTEXITCODE -ne 0) { throw "Testes R10 falharam: $LASTEXITCODE" }
    Write-Host '=== R10: integracao e controle de acesso ==='
    $temp = Join-Path ([System.IO.Path]::GetTempPath()) "etd-r10-$([guid]::NewGuid().ToString('N'))"
    & $python -m pytest -q "--basetemp=$temp" tests/integration/test_experimental_candidate_r10.py
    if ($LASTEXITCODE -ne 0) { throw "Integracao R10 falhou: $LASTEXITCODE" }
    Write-Host '=== Regressoes R09, TypeScript, UI completa e build ==='
    & "$PSScriptRoot\test_r09.ps1" -FullUi
    Write-Host 'VALIDACAO AUTOMATIZADA R10.14: OK'
} finally { Pop-Location }
