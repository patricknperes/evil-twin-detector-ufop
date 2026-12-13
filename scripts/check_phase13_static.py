#!/usr/bin/env python3
"""Static release structure guard only. It never installs, builds or runs an app."""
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
 'release/electron-builder.yml','release/release-policy.json','release/public-config.example.json',
 'scripts/bundle_electron.mjs','scripts/build_release.py','scripts/package_backend.py',
 'scripts/local_api_frozen_entry.py','scripts/release_inventory.py',
 'scripts/configure_desktop_public.py','scripts/install_release.py','tests/unit/test_phase13_packaging.py',
 'apps/desktop/electron/public-config.ts',
 'services/local-api/app/etd_local_api/runtime_resources.py',
 '.github/workflows/release-build-phase15.yml','config/phase13-state.json',
)
for name in required:
    if not (ROOT/name).is_file():raise SystemExit('Missing Phase 13 source: '+name)
for file in ROOT.rglob('*.py'):
    if any(part in {'node_modules','release-staging','release-out'} for part in file.parts):continue
    ast.parse(file.read_text(encoding='utf-8'),filename=str(file))
for file in ROOT.rglob('*.json'):
    if any(part in {'node_modules','release-staging','release-out'} for part in file.parts):continue
    json.loads(file.read_text(encoding='utf-8'))
if not documentation_layout_valid(ROOT):
    raise SystemExit('README cannot be included before the final Phase 14 archive')
main=(ROOT/'apps/desktop/electron/main.ts').read_text()
for marker in ('app.isPackaged ? path.join(app.getAppPath()', "process.resourcesPath, 'backend'", "delete env.PYTHONPATH", 'cwd: app.isPackaged ? path.dirname(bundledBackend)', 'app.isPackaged ? []'):
    assert marker in main,marker
auth=(ROOT/'apps/desktop/electron/auth.ts').read_text()
assert 'publicIdentityConfig()' in auth
public=(ROOT/'apps/desktop/electron/public-config.ts').read_text()
for marker in ('public-config.v1.json','service_role','sb_secret_', 'statSync(file).size'):
    assert marker in public
backend=(ROOT/'scripts/package_backend.py').read_text()
for marker in ('PyInstaller','--onedir','etd_runtime/migrations','etd_runtime/research/features','scikit-learn','--collect-submodules'):
    assert marker in backend,marker
assert 'embedded_resource' in (ROOT/'services/local-api/app/etd_local_api/db.py').read_text()
assert 'embedded_resource' in (ROOT/'services/local-api/app/etd_local_api/inference.py').read_text()
config=(ROOT/'release/electron-builder.yml').read_text()
for marker in ('nsis','AppImage','deb:', 'extraResources:', 'eviltd', 'asar: true'):
    assert marker in config,marker
scripts=(ROOT/'scripts/build_release.py').read_text()
for marker in ('check_npm_dependencies()', 'verify_mobile_release(model_dir)', "'ETD_ANDROID_STORE_FILE'", 'release_inventory.py', 'shutil.copytree(backend', 'gradle_command()'):
    assert marker in scripts,marker
policy=json.loads((ROOT/'release/release-policy.json').read_text())
assert policy['model_updates']['automatic_retraining'] is False
assert policy['model_updates']['automatic_destructive_migrations'] is False
archive=(ROOT/'scripts/archive_phase.py').read_text()
assert '"release-staging"' in archive and '"release-out"' in archive
assert not any('model_release' in p.as_posix() for p in ROOT.glob('apps/android/android/app/src/main/assets/**/*') if p.is_file())
manifest=ET.parse(ROOT/'apps/android/android/app/src/main/AndroidManifest.xml').getroot()
ns='{http://schemas.android.com/apk/res/android}'
app=manifest.find('application')
assert app is not None and app.get(ns+'allowBackup')=='false'
android=(ROOT/'apps/android/android/app/build.gradle').read_text()
for marker in ('ETD_ANDROID_STORE_FILE','ETD_ANDROID_KEY_ALIAS','storePassword','keyPassword'):
    assert marker in android
workflow=(ROOT/'.github/workflows/release-build-phase15.yml').read_text()
assert 'workflow_dispatch:' in workflow and 'RUN_PHASE_15' in workflow
assert not re.search(r'^\s*(push|pull_request):',workflow,re.M)
state=json.loads((ROOT/'config/phase13-state.json').read_text())
for key in ('app_installed','installers_built','apk_built','integration_tests_executed','signatures_verified'):
    assert state[key] is False,key
prev=subprocess.run([sys.executable,str(ROOT/'scripts/check_phase12_static.py')],capture_output=True,text=True)
if prev.returncode:raise SystemExit(prev.stdout+'\n'+prev.stderr)
node=subprocess.run(['node','--check',str(ROOT/'scripts/bundle_electron.mjs')],capture_output=True,text=True)
if node.returncode:raise SystemExit(node.stdout+'\n'+node.stderr)
print('Phase 13 STATIC OK: Python AST; JSON; Electron/Python bundled paths; SDK/keys gates; installer configs;')
print('SHA-256 manifests; release gating; Android manifest; Phase 01-12 regressions. No build, installer, test or ML executed.')
