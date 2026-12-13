$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    Write-Host '=== 1/3: TypeScript ==='
    npm.cmd run typecheck:desktop
    if ($LASTEXITCODE -ne 0) { throw "Typecheck falhou: $LASTEXITCODE" }
    Write-Host '=== 2/3: Suite da interface (incluindo coexistencia dos paineis) ==='
    npm.cmd --workspace @etd/desktop run test:ui
    if ($LASTEXITCODE -ne 0) { throw "Vitest falhou: $LASTEXITCODE" }
    Write-Host '=== 3/3: Build desktop ==='
    npm.cmd run build:desktop
    if ($LASTEXITCODE -ne 0) { throw "Build falhou: $LASTEXITCODE" }
    Write-Host 'VALIDACAO AUTOMATIZADA R11.05.02a: OK'
} finally {
    Pop-Location
}
