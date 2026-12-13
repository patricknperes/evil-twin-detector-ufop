#!/usr/bin/env python3
"""Phase 11 structural verification only. Never run application or scientific/ML tests."""
from __future__ import annotations
import ast
import json
import subprocess
import sys
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT = Path(__file__).resolve().parents[1]
required = [
    'services/local-api/app/etd_local_api/observability.py',
    'services/local-api/app/etd_local_api/reports.py',
    'services/local-api/migrations/versions/0005_observability.py',
    'packages/contracts/src/observability.ts',
    'apps/desktop/renderer/src/ui/ObservabilityPage.tsx',
    'tests/unit/test_observability_phase11.py',
    'tests/integration/test_observability_phase11.py',
    'config/phase11-state.json',
    'config/observability-policy.json',
]
for path in required:
    assert (ROOT/path).is_file(), path
for p in ROOT.rglob('*.py'):
    if 'node_modules' not in p.parts:
        ast.parse(p.read_text(encoding='utf8'), filename=str(p))
for p in ROOT.rglob('*.json'):
    json.loads(p.read_text(encoding='utf8'))
assert documentation_layout_valid(ROOT)
api = (ROOT/'services/local-api/app/etd_local_api/api.py').read_text()
assert 'app.include_router(build_observability_router(get_session))' in api
assert 'app.include_router(build_reports_router(get_session))' in api
assert 'upsert_scan_metrics(' in (ROOT/'services/local-api/app/etd_local_api/scanner.py').read_text()
assert 'scan_ms=scan_ms' in (ROOT/'services/local-api/app/etd_local_api/scanner.py').read_text()
engine = (ROOT/'services/local-api/app/etd_local_api/inference.py').read_text()
assert 'add_eligible_alert(db, result, record' in engine
assert 'feature_duration_ms=features_ms' in engine
report = (ROOT/'services/local-api/app/etd_local_api/reports.py').read_text()
for check in ('safe_csv(', 'mask_bssid(', 'mask_ssid(', 'MAX_PDF_ROWS', 'MAX_CSV_ROWS',
              'SCIENTIFIC_RELEASE_NOT_AVAILABLE', 'reportlab', 'confirm_unmasked', 'sha256'):
    assert check in report, check
alert = (ROOT/'services/local-api/app/etd_local_api/observability.py').read_text()
for check in ('cooldown_seconds', 'add_eligible_alert(', "channel: Literal['IN_APP']",
              'hmac.new(', "result.status.value != 'SUSPEITA'", 'rss_bytes()'):
    assert check in alert, check
migration = (ROOT/'services/local-api/migrations/versions/0005_observability.py').read_text()
for tbl in ('scan_performance', 'analysis_performance', 'alert_event', 'historical_import_result'):
    assert tbl in migration
for file, marker in [('apps/desktop/electron/main.ts', "'etd:report-export'"),
                     ('apps/desktop/electron/preload.ts', "ipcRenderer.invoke('etd:report-export'") ,
                     ('apps/android/android/app/src/main/java/br/ufop/eviltd/LocalStore.kt', 'fun performance('),
                     ('apps/android/android/app/src/main/java/br/ufop/eviltd/EtdNativePlugin.kt', 'store.finishPerformance(')]:
    assert marker in (ROOT/file).read_text(), file
previous = subprocess.run([sys.executable, str(ROOT/'scripts/check_phase10_static.py')],
                          capture_output=True, text=True)
if previous.returncode:
    raise SystemExit(previous.stdout+'\n'+previous.stderr)
assert json.loads((ROOT/'config/phase11-state.json').read_text())['tests_executed'] is False
print('Phase 11 static checks OK: AST, JSON, cumulative prior checks, source invariants.')
print('No live scan, npm build, Android build, database migration, ML inference or test suite executed.')
