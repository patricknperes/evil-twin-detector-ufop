#!/usr/bin/env python3
"""Phase 08 structural and static-only checks; no identity or integrated tests run."""
from __future__ import annotations
import ast
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT=Path(__file__).resolve().parents[1]
files = [
  'apps/desktop/electron/auth.ts','apps/desktop/electron/main.ts','apps/desktop/electron/preload.ts',
  'apps/desktop/electron/storage-capability.ts',
  'apps/desktop/renderer/src/App.tsx','apps/android/web/src/auth.ts','apps/android/web/src/App.tsx',
  'apps/android/web/src/native.ts', 'apps/android/android/app/src/main/java/br/ufop/eviltd/SecureSessionStore.kt',
  'apps/android/android/app/src/main/java/br/ufop/eviltd/EtdNativePlugin.kt',
  'apps/android/android/app/src/androidTest/java/br/ufop/eviltd/SecureSessionStoreInstrumentationTest.kt',
  'packages/contracts/src/auth.ts','packages/contracts/src/auth-redirect.ts',
  'packages/ui-minimal/src/AuthPanel.tsx','tests/unit/auth-redirect.test.ts',
  'config/auth-policy.json','infra/supabase/auth-setup.example.json','config/phase08-state.json',
]
for f in files:
    if not (ROOT/f).is_file():raise SystemExit(f'Missing Phase 08 file: {f}')
if not documentation_layout_valid(ROOT):raise SystemExit('Intermediate README is forbidden')
# Exclude dependencies, generated artifacts and private research data.
excluded_dirs = {
    '.git',
    '.venv',
    'venv',
    'node_modules',
    '__pycache__',
    '.pytest_cache',
    '.mypy_cache',
    '.ruff_cache',
    '.gradle',
    '.idea',
    '.vscode',
    'dist',
    'dist-electron',
    'dist-renderer',
    'dist-web',
    'build',
    'coverage',
    'release-out',
    'release-staging',
}

excluded_paths = {
    'data',
    'artifacts',
    'research/artifacts',
    'research/runs',
    'research/results',
    'research/collections',
    'research/datasets/raw',
    'research/datasets/processed',
    'research/datasets/approvals',
    'research/datasets/splits',
}

python_count = 0
json_count = 0

for directory, dirs, filenames in os.walk(ROOT, followlinks=False):
    current = Path(directory)

    dirs[:] = sorted(
        name for name in dirs
        if name not in excluded_dirs
        and not name.endswith('.egg-info')
        and (current / name).relative_to(ROOT).as_posix()
            not in excluded_paths
    )

    for filename in sorted(filenames):
        path = current / filename

        if path.suffix == '.py':
            ast.parse(
                path.read_text(encoding='utf-8'),
                filename=str(path),
            )
            python_count += 1

        elif path.suffix == '.json':
            json.loads(path.read_text(encoding='utf-8'))
            json_count += 1

print(f'Project Python files validated: {python_count}')
print(f'Project JSON files validated: {json_count}')
manifest=ET.parse(ROOT/'apps/android/android/app/src/main/AndroidManifest.xml').getroot()
ns='{http://schemas.android.com/apk/res/android}'
activity=manifest.find('application/activity')
assert activity is not None
assert any(data.attrib.get(ns+'scheme')=='eviltd' and data.attrib.get(ns+'path')=='/callback'
           for data in activity.findall('intent-filter/data')), 'Missing Android deep link intent filter'
for source in ('apps/android/web/src/auth.ts','apps/desktop/electron/auth.ts'):
    text=(ROOT/source).read_text()
    for expected in ('flowType:\'pkce\'','exchangeCodeForSession','signInWithPassword',
                     'signUp','resetPasswordForEmail','updateUser','signOut',
                     'parseAuthCallback','OFFLINE_LIMITED','getUser'):
        assert expected in text, f'{source}: missing {expected}'
    assert 'service_role' not in text
    assert 'localStorage.setItem' not in text
storage_sources = '\n'.join((ROOT/source).read_text(encoding='utf-8').lower() for source in (
    'apps/desktop/electron/auth.ts',
    'apps/desktop/electron/storage-capability.ts',
    'apps/desktop/electron/main.ts',
))
for expected in ('safeStorage.encryptString','safeStorage.decryptString','getSelectedStorageBackend','profile'):
    assert expected.lower() in storage_sources
for expected in ('AndroidKeyStore','AES/GCM/NoPadding','GCMParameterSpec','KeyGenParameterSpec'):
    assert expected in (ROOT/'apps/android/android/app/src/main/java/br/ufop/eviltd/SecureSessionStore.kt').read_text()
native=(ROOT/'apps/android/android/app/src/main/java/br/ufop/eviltd/EtdNativePlugin.kt').read_text()
for method in ('secureGet','secureSet','secureDelete','secureClear','bindIdentity','unbindIdentity','openAuthUrl'):
    assert re.search(r'@PluginMethod\s+fun\s+'+method+r'\s*\(', native),f'Android bridge lacks {method}'
assert 'HttpsURLConnection' in native and 'native:verified' in native
assert "'AUTH_SESSION_EXPIRED'" in (ROOT/'apps/desktop/electron/main.ts').read_text()
assert "'etd:auth-status'" in (ROOT/'apps/desktop/electron/preload.ts').read_text()
assert "'@supabase/supabase-js'" in (ROOT/'apps/desktop/electron/auth.ts').read_text()
policy=json.loads((ROOT/'config/auth-policy.json').read_text())
assert policy['offline_policy']['last_online_user_verification_max_hours']==12
assert not policy['roles_phase08']['master_admin_enabled']
for pkg in ('apps/desktop/package.json','apps/android/package.json'):
    manifest=json.loads((ROOT/pkg).read_text())
    assert '@supabase/supabase-js' in manifest['dependencies']
status=json.loads((ROOT/'config/phase08-state.json').read_text())
assert status['phase']=='08' and status['deliverable_status']=='IMPLEMENTADO_NAO_VALIDADO'
assert status['external_auth_tested'] is False and status['google_oauth_verified'] is False
assert status['integrated_tests_executed'] is False
# The static checker validates TS/TSX syntax, not dependency-resolved types.
result=subprocess.run([sys.executable,str(ROOT/'scripts/check_phase07_static.py')],capture_output=True,text=True)
if result.returncode: raise SystemExit(result.stdout+'\n'+result.stderr)
print('Phase 08 static audit: required files, secured storage/redirects, native bridge, JSON/XML, Python AST and TS parse OK.')
print('Google OAuth, credentials, npm dependencies, real sign-ins, Android builds and integrated E2E NOT verified.')
