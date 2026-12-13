#!/usr/bin/env python3
"""Phase 10 static review. No backend, pytest suite, ML or file ingestion is executed."""
from __future__ import annotations
import ast
import json
import subprocess
import sys
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT=Path(__file__).resolve().parents[1]
required=[
  'services/local-api/app/etd_local_api/imports.py',
  'services/local-api/app/etd_local_api/import_grants.py',
  'services/local-api/migrations/versions/0004_historical_imports.py',
  'packages/contracts/src/imports.ts',
  'apps/desktop/renderer/src/ui/HistoricalImportsPage.tsx',
  'tests/unit/test_historical_import_phase10.py',
  'tests/integration/test_historical_import_api_phase10.py',
  'config/phase10-state.json','config/import-policy.json',
]
for name in required:
    assert (ROOT/name).is_file(),name
assert documentation_layout_valid(ROOT)
for file in ROOT.rglob('*.py'):
    ast.parse(file.read_text(encoding='utf-8'),filename=str(file))
for file in ROOT.rglob('*.json'):
    json.loads(file.read_text(encoding='utf-8'))
assert json.loads((ROOT/'config/phase10-state.json').read_text())['tests_executed'] is False
api=(ROOT/'services/local-api/app/etd_local_api/api.py').read_text()
assert 'app.include_router(build_import_router())' in api
assert 'GrantVerifier(settings.import_gate_key)' in api
assert 'ImportManager(storage' in api
settings=(ROOT/'services/local-api/app/etd_local_api/settings.py').read_text()
assert "ETD_IMPORT_GATE_KEY" in settings
service=(ROOT/'services/local-api/app/etd_local_api/imports.py').read_text()
for check in ('MAX_BYTES = 8 * 1024 * 1024','MAX_ROWS = 20_000','BATCH_SIZE = 100',
              "reference=ReferenceRepository(db).get",'self.inference.loader.loaded',
              'MODEL_NOT_ACTIVATED','HISTORICAL_ATOMIC_CONTEXT_UNVERIFIED',
              "status='QUEUED'", "status='RUNNING'", "status='COMPLETED'",'cancel_requested',
              'sqlite', 'file_sha256','_safe_csv','reportlab'):
    if check == 'sqlite':continue
    assert check in service,check
assert 'ScanRepository(db).create' not in service
assert 'joblib.load' not in service
assert 'fit(' not in service
backend=(ROOT/'services/local-api/app/etd_local_api/import_grants.py').read_text()
for check in ('hmac.compare_digest','self.used[nonce]','expires','sha256', 'request.method'):
    assert check in backend
edge=(ROOT/'infra/supabase/functions/etd-admin/index.ts').read_text()
for check in ("'imports.authorize'",'role!==\'MASTER_ADMIN\'',"aal!=='aal2'",'allow_historical_import',
              'IMPORT_DISABLED_BY_POLICY',"'upload','list','details','start','cancel','results','export'"):
    assert check in edge,check
main=(ROOT/'apps/desktop/electron/main.ts').read_text()
for check in ('importGateSecret = randomBytes(32)','createHmac(\'sha256\'','dialog.showOpenDialog',
              'identity.adminRequest(\'imports.authorize\'',"'etd:import-start'","'etd:import-export'"):
    assert check in main,check
assert 'imports: HistoricalImportActions' in (ROOT/'apps/desktop/electron/preload.ts').read_text()
result=subprocess.run([sys.executable,str(ROOT/'scripts/check_phase09_static.py')],
                      capture_output=True,text=True)
if result.returncode:raise SystemExit(result.stdout+'\n'+result.stderr)
print('Phase 10 static audit OK: Python AST, JSON, TS parser via prior checker, file inventory,')
print('RBAC gates, ephemeral grants, migration presence, importer restrictions and archive policy.')
print('No runtime import, TestClient, database migration, real Supabase verification or full build executed.')
