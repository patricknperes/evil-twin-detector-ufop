#!/usr/bin/env python3
"""Check phase-05 structure, schemas, route declarations and TS syntax without running the app."""
from __future__ import annotations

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
REQUIRED = [
    'services/local-api/app/etd_local_api/inference.py',
    'services/local-api/app/etd_local_api/api.py',
    'services/local-api/app/etd_local_api/repositories.py',
    'services/local-api/migrations/versions/0002_inference_reference_audit.py',
    'scripts/reference_cli.py', 'scripts/model_release_cli.py',
    'tests/unit/test_inference_phase05.py', 'tests/integration/test_analysis_api_phase05.py',
    'packages/contracts/schemas/api/ModelState.schema.json',
    'packages/contracts/schemas/api/AnalysisPage.schema.json',
    'packages/contracts/schemas/api/AnalysisRunSummary.schema.json',
    'config/phase05-state.json',
]


def main() -> int:
    missing = [name for name in REQUIRED if not (ROOT / name).is_file()]
    if missing:
        raise SystemExit(f'Phase 05 missing: {missing}')
    count = 0
    for file in ROOT.rglob('*.py'):
        if not any(part in {'.venv', 'venv', '__pycache__'} for part in file.parts):
            ast.parse(file.read_text(encoding='utf-8'), filename=str(file))
            count += 1
    schema_count = 0
    for file in ROOT.rglob('*.json'):
        if 'node_modules' in file.parts:
            continue
        contents = json.loads(file.read_text(encoding='utf-8'))
        if file.name.endswith('.schema.json'):
            Draft202012Validator.check_schema(contents)
            schema_count += 1
    if not documentation_layout_valid(ROOT):
        raise SystemExit('Intermediate phase may not include a README')
    sys.path[:0] = [str(ROOT / 'packages/contracts/python'),
                    str(ROOT / 'services/local-api/app')]
    from etd_local_api.api import create_app
    from etd_local_api.settings import Settings
    app = create_app(Settings('127.0.0.1', 65530, 'x' * 48, Path('/tmp/etd-static-only')))
    routes = {(method, route.path) for route in app.routes for method in getattr(route, 'methods', ())}
    for pair in [
        ('GET', '/api/v1/model/active'), ('GET', '/api/v1/analyses'),
        ('GET', '/api/v1/analyses/{analysis_id}'),
        ('GET', '/api/v1/references'), ('GET', '/api/v1/references/{reference_id}'),
        ('GET', '/api/v1/networks/{observation_id}'), ('GET', '/api/v1/diagnostics'),
        ('POST', '/api/v1/analysis/scans/{scan_id}'),
    ]:
        if pair not in routes:
            raise SystemExit(f'Missing private endpoint: {pair}')
    from etd_local_api.inference import ModelState, AnalysisPage, AnalysisRunSummary
    for model in [ModelState, AnalysisPage, AnalysisRunSummary]:
        expected = json.dumps(model.model_json_schema(), indent=2, ensure_ascii=False) + '\n'
        path = ROOT / f'packages/contracts/schemas/api/{model.__name__}.schema.json'
        if path.read_text(encoding='utf-8') != expected:
            raise SystemExit(f'Stale schema: {model.__name__}')
    phase = json.loads((ROOT / 'config/phase05-state.json').read_text(encoding='utf-8'))
    if phase['trained_model_generated'] or phase['real_inference_scores_generated'] or phase['integrated_tests_executed']:
        raise SystemExit('No validated science or integrated run is allowed in the Fase 05 claim')
    if any(ROOT.rglob('*.joblib')) or any(ROOT.rglob('*.sqlite3')):
        raise SystemExit('Model or database may not be part of source distribution')

    node = shutil.which('node')
    npm = shutil.which('npm')
    ts_count = 0
    if node and npm:
        prefix = subprocess.check_output([npm, 'root', '-g'], text=True).strip()
        script = r'''
const ts = require('typescript');
const fs = require('fs');
let files = process.argv.slice(1);
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(source, { fileName: file, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
                       target: ts.ScriptTarget.ES2022 }});
  const errs = (output.diagnostics ?? []).filter(d => d.category === ts.DiagnosticCategory.Error);
  if (errs.length) {
    for (const error of errs) process.stderr.write(`${file}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}\n`);
    process.exitCode = 1;
  }
}
'''
        sources = [str(p) for p in ROOT.rglob('*.ts') if 'node_modules' not in p.parts and not p.name.endswith('.d.ts')]
        sources += [str(p) for p in ROOT.rglob('*.tsx') if 'node_modules' not in p.parts]
        env = dict(os.environ, NODE_PATH=prefix)
        run = subprocess.run([node, '-e', script, *sources], capture_output=True, text=True, env=env)
        if run.returncode:
            raise SystemExit('TS/TSX transpiler syntax check failed: ' + run.stderr)
        ts_count = len(sources)
    print(f'Phase 05 static checks passed: {count} Python AST, {schema_count} JSON Schemas, '
          f'{ts_count} TypeScript sources, endpoints, approved state, no README or private data')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
