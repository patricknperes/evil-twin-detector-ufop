# Run only after npm install and the Python dependencies have been installed.
# No installation, cleanup, real scan, login, deletion or model activation is performed.
param([string]$Python = '')
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (-not $Python) {
    if (Test-Path '.venv\Scripts\python.exe') { $Python = (Resolve-Path '.venv\Scripts\python.exe').Path }
    else { $Python = 'python' }
}
function Invoke-Checked([string]$Command, [string[]]$Arguments) {
    Write-Host ('>> ' + $Command + ' ' + ($Arguments -join ' '))
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Verificacao falhou (codigo $LASTEXITCODE): $Command $($Arguments -join ' ')" }
}
# Prevent accidental use of remote Supabase test identities; restore environment afterwards.
$remote = @('ETD_TEST_ADMIN_FUNCTION_URL','ETD_TEST_PUBLISHABLE_KEY','ETD_TEST_USER_AAL1_JWT','ETD_TEST_MASTER_AAL1_JWT','ETD_TEST_MASTER_AAL2_JWT')
$saved = @{}
foreach ($name in $remote) { $saved[$name] = [Environment]::GetEnvironmentVariable($name,'Process'); [Environment]::SetEnvironmentVariable($name,$null,'Process') }
try {
    Invoke-Checked 'node' @('--version')
    Invoke-Checked 'npm.cmd' @('--version')
    Invoke-Checked $Python @('--version')
    Invoke-Checked 'node' @('scripts/check-redesign-dependencies.cjs')
    Invoke-Checked 'node' @('scripts/check_permissions_f01.cjs')
    Invoke-Checked 'node' @('scripts/check_public_monitoring_f02.cjs')
    Invoke-Checked 'node' @('scripts/check_laboratory_f03.cjs')
    Invoke-Checked 'node' @('scripts/check_laboratory_f04.cjs')
    Invoke-Checked 'node' @('scripts/check_isolation_f05.cjs')
    Invoke-Checked 'node' @('scripts/check_authentication_f06.cjs')
    Invoke-Checked $Python @('scripts/check_structure.py')
    Invoke-Checked $Python @('scripts/export_contract_schemas.py','--check')
    Invoke-Checked $Python @('-m','pytest','-q')
    Invoke-Checked $Python @('scripts/phase15_smoke_local.py')
    Invoke-Checked 'npm.cmd' @('run','typecheck:contracts')
    Invoke-Checked 'npm.cmd' @('run','typecheck:desktop')
    Invoke-Checked 'npm.cmd' @('--workspace','@etd/desktop','run','check:tailwind')
    Invoke-Checked 'npm.cmd' @('--workspace','@etd/desktop','run','test:ui')
    Invoke-Checked 'npm.cmd' @('run','build:desktop')
    Invoke-Checked 'npm.cmd' @('run','typecheck:android')
    Invoke-Checked 'npm.cmd' @('--workspace','@etd/android','run','test:web')
    Invoke-Checked 'npm.cmd' @('run','build:android:web')
    Write-Host 'Verificacoes automatizadas concluidas. Electron, Supabase, Wi-Fi e Android fisico ainda exigem o roteiro manual.'
} finally {
    foreach ($name in $remote) { [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process') }
}
