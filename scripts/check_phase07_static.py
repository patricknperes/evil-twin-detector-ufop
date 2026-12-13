#!/usr/bin/env python3
"""Static-only audit; never compiles, runs, scans, trains, or builds the app."""
from __future__ import annotations
import ast
import json
import os
import re
import shutil
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

from jsonschema import Draft202012Validator

from readme_policy import documentation_layout_valid

ROOT=Path(__file__).resolve().parents[1]
ANDROID=ROOT/'apps/android'
P='apps/android/android/app/src/main/java/br/ufop/eviltd/'
REQUIRED=(
    'apps/android/package.json', 'apps/android/vite.config.ts',
    'apps/android/capacitor.config.ts','apps/android/web/src/App.tsx',
    'apps/android/web/src/native.ts','apps/android/web/src/styles.css',
    'apps/android/android/settings.gradle','apps/android/android/build.gradle',
    'apps/android/android/app/build.gradle','apps/android/android/gradle/wrapper/gradle-wrapper.properties',
    'apps/android/android/app/src/main/AndroidManifest.xml',
    P+'MainActivity.kt',P+'EtdNativePlugin.kt',P+'WifiCollector.kt',
    P+'WifiObservation.kt',P+'LocalStore.kt',P+'FrozenModelRuntime.kt',
    'scripts/mobile_parity_gate.py','scripts/build_android_debug.py',
    'research/features/mobile_release.schema.json','config/phase07-state.json',
    'apps/android/android/app/src/test/java/br/ufop/eviltd/WifiNormalizerTest.kt',
    'apps/android/android/app/src/androidTest/java/br/ufop/eviltd/LocalStoreInstrumentationTest.kt',
)
for relative in REQUIRED:
    if not (ROOT/relative).is_file():raise SystemExit(f'Missing {relative}')
if not documentation_layout_valid(ROOT):raise SystemExit('Intermediate README not permitted')
for path in ROOT.rglob('*.py'):
    if 'node_modules' not in path.parts:ast.parse(path.read_text(),filename=str(path))
for path in ROOT.rglob('*.json'):
    data=json.loads(path.read_text())
    if path.name.endswith('.schema.json'):Draft202012Validator.check_schema(data)
manifest=ET.parse(ANDROID/'android/app/src/main/AndroidManifest.xml').getroot()
ns='{http://schemas.android.com/apk/res/android}'
permissions={node.attrib.get(ns+'name') for node in manifest.findall('uses-permission')}
for permission in ('android.permission.ACCESS_FINE_LOCATION','android.permission.NEARBY_WIFI_DEVICES',
                   'android.permission.ACCESS_WIFI_STATE','android.permission.CHANGE_WIFI_STATE'):
    if permission not in permissions:raise SystemExit(f'Missing Android manifest permission: {permission}')
app=manifest.find('application')
if app is None or app.attrib.get(ns+'allowBackup')!='false' or app.attrib.get(ns+'usesCleartextTraffic')!='false':
    raise SystemExit('Android privacy flags must fail closed')
gradle=(ANDROID/'android/app/build.gradle').read_text()
for expected in ('minSdk 26','targetSdk 35','onnxruntime-android','project(\':capacitor-android\')'):
    if expected not in gradle:raise SystemExit(f'Gradle missing: {expected}')
plugin=(ANDROID/P.removeprefix('apps/android/android/')+'EtdNativePlugin.kt') if False else ROOT/(P+'EtdNativePlugin.kt')
plugin_text=plugin.read_text()
for method in ('diagnostics','requestWifiPermissions','scan','dashboard','listScans',
               'getScan','listObservations','listAnalyses','modelState','getSettings','setSettings','clearHistory'):
    if not re.search(r'@PluginMethod\s+fun\s+'+re.escape(method)+r'\s*\(',plugin_text):
        raise SystemExit(f'Unimplemented native bridge method: {method}')
if 'localhost' in plugin_text or 'http://' in plugin_text:raise SystemExit('Android must not call the desktop')
code=(ROOT/(P+'FrozenModelRuntime.kt')).read_text()
for gate in ('MODEL_SHA256_MISMATCH','PARITY_SHA256_MISMATCH','ANDROID_DESKTOP_PARITY_MISMATCH',
             'MODEL_RELEASE_MISSING','INFERENCE_NOT_VALIDATED','STALE_SCAN_RESULTS'):
    if gate not in code:raise SystemExit('Missing ML scientific gate: '+gate)
package=json.loads((ANDROID/'package.json').read_text())
for pkg in ('@capacitor/core','@capacitor/android','@etd/contracts','react'):
    if pkg not in package['dependencies']:raise SystemExit('Missing Android JS dependency: '+pkg)
scan_policy=(ANDROID/'web/src/App.tsx').read_text()
if 'visibilitychange' not in scan_policy or 'Math.max(300' not in scan_policy:
    raise SystemExit('Foreground scan rate limiting not found')
phase=json.loads((ROOT/'config/phase07-state.json').read_text())
if any(phase.get(key) for key in ('android_apk_built','android_collector_executed','trained_model_generated',
                                   'real_inference_scores_generated','integrated_tests_executed')):
    raise SystemExit('Phase 07 must not claim runtime evidence or fitted model')
# Use global TypeScript only for parser-level diagnostics. No resolved dependencies/full type check claimed.
node=shutil.which('node')
count_ts=0
if node and shutil.which('npm'):
    prefix=subprocess.check_output(['npm','root','-g'],text=True).strip()
    js=r'''
const ts=require('typescript'), fs=require('fs');
for(const file of process.argv.slice(1)) {
 const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file, reportDiagnostics:true,
 compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});
 const bad=(out.diagnostics||[]).filter(x=>x.category===ts.DiagnosticCategory.Error);
 for(const item of bad) process.stderr.write(file+': '+ts.flattenDiagnosticMessageText(item.messageText,'\\n')+'\\n');
 if(bad.length)process.exitCode=1;
}'''
    paths=[str(x) for x in ROOT.rglob('*') if x.suffix in ('.ts','.tsx') and 'node_modules' not in x.parts and not x.name.endswith('.d.ts')]
    result=subprocess.run([node,'-e',js,*paths],capture_output=True,text=True,env=dict(os.environ,NODE_PATH=prefix))
    if result.returncode:raise SystemExit('TS syntax failure: '+result.stderr)
    count_ts=len(paths)
print(f'Phase 07 static audit: {len(REQUIRED)} required files, manifest, scientific runtime gates, '
      f'Python/JSON syntax, {count_ts} TypeScript/TSX parses; Kotlin/Gradle execution NOT validated.')
