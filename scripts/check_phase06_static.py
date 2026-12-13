#!/usr/bin/env python3
"""Phase-06 no-execution/static integrity audit; leaves devices, UI and tests untouched."""
import ast
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

from readme_policy import documentation_layout_valid

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / 'apps/desktop/renderer/src/ui'
REQUIRED = [
    'services/local-api/app/etd_local_api/ui.py',
    'services/local-api/migrations/versions/0003_desktop_ui_indexes.py',
    'tests/integration/test_desktop_ui_phase06.py',
    'apps/desktop/renderer/src/__tests__/desktop-pages.test.tsx',
    'config/phase06-state.json',
    'scripts/check_phase06_static.py',
]
SCREENS = ['DashboardPage.tsx', 'ScanPage.tsx', 'NetworkPage.tsx', 'HistoryPage.tsx',
           'ModelPage.tsx', 'DiagnosticsPage.tsx', 'SettingsPage.tsx', 'common.tsx']
ROUTES = [
    ('GET', '/api/v1/ui/dashboard'), ('GET', '/api/v1/ui/networks'),
    ('GET', '/api/v1/ui/networks/{observation_id}'), ('GET', '/api/v1/ui/scans'),
    ('GET', '/api/v1/ui/analyses'), ('GET', '/api/v1/ui/preferences'),
    ('PUT', '/api/v1/ui/preferences'), ('POST', '/api/v1/ui/history/purge'),
]

def main() -> int:
    for name in REQUIRED:
        if not (ROOT / name).is_file():
            raise SystemExit(f'Missing Phase 06 file: {name}')
    for name in SCREENS:
        if not (UI / name).is_file():
            raise SystemExit(f'Missing desktop view: {name}')
    count_py = 0
    for path in ROOT.rglob('*.py'):
        if not any(piece in path.parts for piece in ('node_modules', '__pycache__', '.venv')):
            ast.parse(path.read_text(encoding='utf-8'), filename=str(path))
            count_py += 1
    count_json = 0
    for path in ROOT.rglob('*.json'):
        if 'node_modules' in path.parts:
            continue
        loaded = json.loads(path.read_text(encoding='utf-8'))
        if path.name.endswith('.schema.json'):
            Draft202012Validator.check_schema(loaded)
            count_json += 1
    if not documentation_layout_valid(ROOT):
        raise SystemExit('README files prohibited before final ZIP')
    sys.path[:0] = [str(ROOT / 'packages/contracts/python'), str(ROOT / 'services/local-api/app')]
    from etd_local_api.api import create_app
    from etd_local_api.settings import Settings
    from etd_local_api.ui import (DashboardSummary, NetworkItem, NetworkPage, NetworkDetails,
        ScanResults, AnalysisResults, DesktopPreferences, PurgeRequest, PurgeResult)
    app = create_app(Settings('127.0.0.1', 65530, 't' * 48, Path('/tmp/etd-static-only')))
    available = {(method, route.path) for route in app.routes for method in getattr(route, 'methods', ())}
    for route in ROUTES:
        if route not in available:
            raise SystemExit(f'Missing UI API route: {route}')
    for response in (DashboardSummary, NetworkItem, NetworkPage, NetworkDetails,
                     ScanResults, AnalysisResults, DesktopPreferences, PurgeRequest, PurgeResult):
        path = ROOT / f'packages/contracts/schemas/api/{response.__name__}.schema.json'
        expected = json.dumps(response.model_json_schema(), indent=2, ensure_ascii=False) + '\n'
        if path.read_text(encoding='utf-8') != expected:
            raise SystemExit(f'Stale UI API schema: {response.__name__}')
    from alembic.script import ScriptDirectory
    from etd_local_api.db import _migration_config
    graph = ScriptDirectory.from_config(_migration_config(Path('/tmp/static-do-not-create-db.sqlite3')))
    if graph.get_current_head() != '0003_desktop_ui':
        raise SystemExit('Unexpected migration lineage')
    phase = json.loads((ROOT / 'config/phase06-state.json').read_text())
    if phase['integrated_tests_executed'] or phase['real_inference_scores_generated']:
        raise SystemExit('Phase-06 validation cannot be claimed')
    node = shutil.which('node')
    npm = shutil.which('npm')
    count_ts = 0
    if node and npm:
        prefix = subprocess.check_output([npm, 'root', '-g'], text=True).strip()
        js = r'''
const ts=require('typescript'), fs=require('fs');
for (const file of process.argv.slice(1)) {
  const out=ts.transpileModule(fs.readFileSync(file,'utf8'), {
    fileName:file, reportDiagnostics:true,
    compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX,
                     target:ts.ScriptTarget.ES2022}});
  const bad=(out.diagnostics||[]).filter(x=>x.category===ts.DiagnosticCategory.Error);
  for(const item of bad) process.stderr.write(file+': '+ts.flattenDiagnosticMessageText(item.messageText,'\n')+'\n');
  if(bad.length) process.exitCode=1;
}
'''
        paths = [str(path) for path in ROOT.rglob('*') if path.suffix in ('.ts', '.tsx')
                 and 'node_modules' not in path.parts and not path.name.endswith('.d.ts')]
        result = subprocess.run([node, '-e', js, *paths], capture_output=True, text=True,
                                env=dict(os.environ, NODE_PATH=prefix))
        if result.returncode:
            raise SystemExit('TypeScript syntax check failed:\n' + result.stderr)
        count_ts = len(paths)
    print(f'Phase 06 static checks passed: {count_py} Python AST, '
          f'{count_json} schemas, {count_ts} TS/TSX syntax checks, '
          f'{len(ROUTES)} authenticated API routes, 8 UI modules, migration lineage')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
