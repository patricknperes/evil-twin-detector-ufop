#!/usr/bin/env python3
"""Static-only source release gate for the final cumulative archive.

Does not install packages, start applications, migrate databases, train models,
call OAuth or Wi-Fi services, build installers, or execute application test suites.
"""
from __future__ import annotations

import ast
import json
import re
import subprocess
import sys
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = (
    'README.md', 'config/traceability.json', 'config/phase14-state.json',
    'config/requirements.json', 'scripts/archive_phase.py',
    'scripts/check_phase13_static.py', 'scripts/readme_policy.py',
    '.github/workflows/static-checks.yml',
    '.github/workflows/validation-phase15.yml',
    '.github/workflows/release-build-phase15.yml',
    'release/electron-builder.yml',
)
ALLOWED = {'IMPLEMENTADO_NAO_VALIDADO', 'VALIDADO', 'BLOQUEADO', 'INCOMPLETO'}
SENSITIVE_SUFFIXES = {'.key', '.pem', '.p12', '.pfx', '.jks', '.keystore', '.sqlite',
                      '.sqlite3', '.db', '.joblib', '.pkl', '.pickle', '.pcap', '.pcapng',
                      '.npy', '.npz', '.apk', '.aab', '.exe', '.deb', '.AppImage'}
SENSITIVE_PARTS = {'node_modules', '.venv', 'venv', 'release-staging', 'release-out',
                   '__pycache__', '.git'}
PRIVATE_PREFIXES = (
    'research/datasets/raw/', 'research/datasets/processed/',
    'research/datasets/approvals/', 'research/datasets/splits/',
    'research/artifacts/', 'research/runs/', 'research/results/',
    'apps/android/android/app/src/main/assets/model_release/',
)


def check() -> int:
    for name in REQUIRED:
        if not (ROOT / name).is_file():
            raise SystemExit(f'Phase 14 missing required file: {name}')
    if not documentation_layout_valid(ROOT):
        raise SystemExit('Exactly one root README.md is mandatory in the final project')
    state = json.loads((ROOT / 'config/phase14-state.json').read_text(encoding='utf-8'))
    assert state['phase'] == '14' and state['archive_kind'] == 'final'
    assert state['readme_count'] == 1
    for key in ('build_outputs_created', 'tests_executed', 'integrated_tests_executed',
                'real_wifi_scans_executed', 'model_trained', 'monograph_completed'):
        assert state[key] is False, f'Unverified claim in Phase 14: {key}'

    requirements = json.loads((ROOT / 'config/requirements.json').read_text(encoding='utf-8'))
    trace = json.loads((ROOT / 'config/traceability.json').read_text(encoding='utf-8'))
    rows = trace['improvements']
    assert len(rows) == 15
    assert [x['id'] for x in rows] == [f'M{i:02d}' for i in range(1, 16)]
    assert [x['id'] for x in requirements['improvements']] == [x['id'] for x in rows]
    for requirement, row in zip(requirements['improvements'], rows):
        assert row['status'] in ALLOWED and row['status'] != 'VALIDADO'
        assert row['status'] == requirement['status'], row['id']
        assert row['code_evidence'] and row['limitation'] and row['phase15_evidence_needed'], row['id']
        assert all((ROOT / file).is_file() and not Path(file).is_absolute()
                   for file in row['code_evidence']), row['id']
    assert len({x['id'] for x in rows}) == 15

    bad = []
    for path in ROOT.rglob('*'):
        if not path.is_file():
            continue
        rel = path.relative_to(ROOT).as_posix()
        if path.is_symlink() or path.suffix in SENSITIVE_SUFFIXES or path.name in ('.env',):
            bad.append(rel)
        if any(part in SENSITIVE_PARTS for part in path.relative_to(ROOT).parts):
            # Build caches can appear during static verification; the archiver excludes them.
            continue
        if any(rel.startswith(prefix) for prefix in PRIVATE_PREFIXES):
            bad.append(rel)
        if path.suffix == '.py':
            ast.parse(path.read_text(encoding='utf-8'), filename=rel)
        elif path.suffix == '.json':
            json.loads(path.read_text(encoding='utf-8'))
    if bad:
        raise SystemExit('Unsafe/unsupported files in final source tree: ' + ', '.join(sorted(set(bad))))
    env = (ROOT / '.env.example').read_text(encoding='utf-8')
    for line in env.splitlines():
        match = re.fullmatch(r'\s*(?:SUPABASE_SERVICE_ROLE_KEY|ETD_RUNTIME_TOKEN|ETD_IMPORT_GATE_KEY)=(.*)', line)
        if match and match.group(1).strip():
            raise SystemExit('Private secret is present in the public environment example')
    if '-----BEGIN PRIVATE KEY-----' in env:
        raise SystemExit('Private key in example environment file')

    catalog = json.loads((ROOT / 'research/datasets/catalog/sources.json').read_text())
    assert all(row['training_status'] == 'BLOCKED' for row in catalog['sources'])
    lock = json.loads((ROOT / 'package-lock.json').read_text())
    unresolved = 'node_modules/electron' not in lock.get('packages', {})
    if unresolved and state['gates']['npm_lockfile'] != 'BLOQUEADO':
        raise SystemExit('Unresolved npm dependency tree incorrectly marked complete')

    readme = (ROOT / 'README.md').read_text(encoding='utf-8')
    for title in ('Arquitetura', 'Pré-requisitos', 'Supabase', 'MFA', 'Datasets',
                  'treinamento', 'Android', 'Windows', 'Linux', 'testes',
                  'Fase 15', 'privacidade', 'monografia'):
        if title.casefold() not in readme.casefold():
            raise SystemExit('Operational README is missing: ' + title)
    workflow = (ROOT / '.github/workflows/static-checks.yml').read_text(encoding='utf-8')
    if 'python scripts/check_phase14_static.py' not in workflow:
        raise SystemExit('Final static gate missing from CI')
    for name in ('validation-phase15.yml', 'release-build-phase15.yml'):
        text = (ROOT / '.github/workflows' / name).read_text(encoding='utf-8')
        if 'RUN_PHASE_15' not in text or 'workflow_dispatch:' not in text:
            raise SystemExit('Phase 15 pipeline must remain manually gated: ' + name)
    previous = subprocess.run([sys.executable, str(ROOT / 'scripts/check_phase13_static.py')],
                              capture_output=True, text=True, check=False)
    if previous.returncode:
        raise SystemExit('Earlier static phase regression:\n' + previous.stdout + previous.stderr)
    print('Phase 14 STATIC OK: 15 tracked requirements, one root README, final-state honesty,')
    print('private-file exclusion, Python AST, JSON, prepared CI and cumulative Phase 01-13 checks.')
    print('npm lockfile:', 'UNRESOLVED / BLOCKED' if unresolved else 'HAS RESOLVED PACKAGE ENTRIES; NOT BUILD-VALIDATED')
    print('No application, unit/integration/E2E suite, scientific training, data migration,')
    print('actual installer build, Android APK or Wi-Fi scanner has been executed.')
    return 0


if __name__ == '__main__':
    raise SystemExit(check())
