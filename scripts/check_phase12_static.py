#!/usr/bin/env python3
"""Strictly static Phase 12 audit. Never launches services, tests, Wi-Fi or ML."""
from __future__ import annotations
import ast
import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT=Path(__file__).resolve().parents[1]
required=(
  '.github/workflows/static-checks.yml',
  '.github/workflows/validation-phase15.yml',
  'services/local-api/app/etd_local_api/request_security.py',
  'tests/unit/test_phase12_security.py',
  'tests/integration/test_phase12_http_policy.py',
  'tests/e2e/desktop.smoke.spec.ts',
  'tests/security/security-cases.json',
  'apps/android/android/app/src/androidTest/java/br/ufop/eviltd/LocalStoreRetentionInstrumentationTest.kt',
  'config/security-policy.json','config/phase12-state.json',
)
for path in required:
    if not (ROOT/path).is_file():raise SystemExit('Missing '+path)
for p in ROOT.rglob('*.py'):
    ast.parse(p.read_text(encoding='utf8'),filename=str(p))
for p in ROOT.rglob('*.json'):
    json.loads(p.read_text(encoding='utf8'))
if not documentation_layout_valid(ROOT):raise SystemExit('README not allowed before final phase')
security=(ROOT/'config/security-policy.json').read_text()
policy=json.loads(security)
assert policy['security_testing']['execute_full_suite_only_in_phase15'] is True
assert policy['sessions']['master_admin_offline'] is False
api=(ROOT/'services/local-api/app/etd_local_api/api.py').read_text()
for marker in ('check_request_metadata(', 'Referrer-Policy', 'Permissions-Policy', 'x-etd-runtime-key'):
    assert marker in api,marker
request=(ROOT/'services/local-api/app/etd_local_api/request_security.py').read_text()
for marker in ('MAX_JSON_BYTES','MAX_IMPORT_BYTES','transfer-encoding','content-length','REQUEST_TOO_LARGE'):
    assert marker in request,marker
assert 'preflight_integrity(path)' in (ROOT/'services/local-api/app/etd_local_api/db.py').read_text()
main=(ROOT/'apps/desktop/electron/main.ts').read_text()
for marker in ('REMOTE_RENDERER_FORBIDDEN','will-attach-webview','onBeforeRequest','app.isPackaged', 'contextIsolation: true', 'sandbox: true'):
    assert marker in main,marker
for file in ('apps/desktop/electron/auth.ts','apps/android/web/src/auth.ts'):
    source=(ROOT/file).read_text()
    assert 'allowedOfflineWindow' in source
for file in ('apps/desktop/renderer/src/App.tsx','apps/android/web/src/App.tsx'):
    source=(ROOT/file).read_text()
    for event in ("'online'","'offline'","'visibilitychange'"):
        assert event in source,file
plugin=(ROOT/'apps/android/android/app/src/main/java/br/ufop/eviltd/EtdNativePlugin.kt').read_text()
store=(ROOT/'apps/android/android/app/src/main/java/br/ufop/eviltd/LocalStore.kt').read_text()
for marker in ('@PluginMethod fun purgeHistory','CONFIRMATION_REQUIRED','RETENTION_DAYS_OUT_OF_RANGE'):
    assert marker in plugin,marker
for marker in ('purgeOldHistory(days: Int)','manual_retention_days','oldVersion < 3','db.beginTransaction()'):
    assert marker in store,marker
manifest=ET.parse(ROOT/'apps/android/android/app/src/main/AndroidManifest.xml').getroot()
ns='{http://schemas.android.com/apk/res/android}'
app=manifest.find('application')
assert app is not None and app.get(ns+'allowBackup')=='false' and app.get(ns+'usesCleartextTraffic')=='false'
assert 'Content-Security-Policy' in (ROOT/'apps/android/web/index.html').read_text()
workflow=(ROOT/'.github/workflows/static-checks.yml').read_text()
final=(ROOT/'.github/workflows/validation-phase15.yml').read_text()
assert 'python scripts/check_phase12_static.py' in workflow
assert "RUN_PHASE_15" in final and 'workflow_dispatch' in final
assert not any(line.lstrip().startswith(('push:','pull_request:')) for line in final.splitlines())
state=json.loads((ROOT/'config/phase12-state.json').read_text())
assert state['tests_executed'] is False and state['ci_pipeline_executed'] is False
previous=subprocess.run([sys.executable,str(ROOT/'scripts/check_phase11_static.py')],capture_output=True,text=True)
if previous.returncode:raise SystemExit(previous.stdout+'\n'+previous.stderr)
print('Phase 12 static checks OK: Python AST, JSON, Android manifest, private API bounds, offline policy,')
print('desktop and Android restrictions, CI gates, test inventory and all prior phase checks.')
print('No tests, Electron/Android build, database migration, Wi-Fi scan, Supabase, ML or CI was executed.')
