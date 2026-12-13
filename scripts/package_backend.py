#!/usr/bin/env python3
"""Build the Python backend for the HOST OS, embedding Alembic and feature schema.

This script builds only on an operator's configured machine. No binary is shipped
with a source-only phase ZIP. Python scientific dependencies are included so a
separately approved local joblib model can be used without system Python.
"""
from __future__ import annotations

import argparse
import importlib.metadata
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'release-staging' / 'backend-out'
DATA = ROOT / 'services/local-api/migrations'
FEATURES = ROOT / 'research/features/feature_schema.json'


def require(module: str, distribution: str | None = None) -> None:
    try:
        importlib.metadata.version(distribution or module)
    except importlib.metadata.PackageNotFoundError as exc:
        raise SystemExit(f'Missing installed Python dependency: {distribution or module}; install .[science] and pyinstaller in a private release environment') from exc


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--clean', action='store_true')
    p.add_argument('--desktop-release', type=Path, help='Privately reviewed desktop release directory')
    p.add_argument('--expected-manifest-sha256', help='Digest verified independently by release operator')
    p.add_argument('--academic-candidate', type=Path, help='Exact frozen R10 candidate; private academic evaluation only')
    args = p.parse_args()
    if args.academic_candidate and (args.desktop_release or args.expected_manifest_sha256):
        p.error('Academic candidate and production release are mutually exclusive')
    if bool(args.desktop_release) != bool(args.expected_manifest_sha256):
        p.error('Both desktop release and independently verified manifest digest are required')
    for dist in ('PyInstaller','fastapi','uvicorn','SQLAlchemy','alembic','pydantic','reportlab',
                 'numpy','scipy','scikit-learn','joblib'):
        require(dist)
    if not DATA.is_dir() or not FEATURES.is_file():
        raise SystemExit('Missing required backend data resources')
    if args.clean:
        shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True, exist_ok=True)
    sep = os.pathsep
    cmd = [sys.executable, '-m', 'PyInstaller', '--noconfirm', '--clean', '--onedir',
           '--name', 'etd-local-api', '--distpath', str(OUT),
           '--workpath', str(ROOT / 'release-staging' / 'pyinstaller-work'),
           '--specpath', str(ROOT / 'release-staging'),
           '--paths', str(ROOT / 'services/local-api/app'),
           '--paths', str(ROOT),
           '--hidden-import', 'research.datasets.pipeline.records',
           '--exclude-module', 'research.training',
           '--exclude-module', 'research.evaluation',
           '--exclude-module', 'scripts.ml_cli',
           '--exclude-module', 'scripts.datasets_cli',
           '--exclude-module', 'scripts.science_collection_cli',
           '--paths', str(ROOT / 'packages/contracts/python'),
           '--add-data', f'{DATA}{sep}etd_runtime/migrations',
           '--add-data', f'{FEATURES}{sep}etd_runtime/research/features',
           '--add-data', f'{FEATURES}{sep}research/features',
           '--collect-submodules', 'sklearn',
           '--collect-submodules', 'scipy',
           '--collect-submodules', 'alembic',
           '--hidden-import', 'uvicorn.logging',
           '--hidden-import', 'uvicorn.loops.auto',
           '--hidden-import', 'uvicorn.protocols.http.auto',
           '--hidden-import', 'uvicorn.lifespan.on',
           str(ROOT / 'scripts/local_api_frozen_entry.py')]
    if args.desktop_release:
        from stage_production_model import stage
        bundle = OUT.parent / 'production-model'
        stage(args.desktop_release, args.expected_manifest_sha256, bundle)
        from etd_local_api.production_model import digest
        anchor_dir = OUT.parent / 'production-anchor'
        anchor_dir.mkdir(exist_ok=True)
        (anchor_dir / 'etd_production_anchor_f05.py').write_text(f'INVENTORY_SHA256 = {digest(bundle / "inventory.json")!r}\n', encoding='utf-8')
        cmd[-1:-1] = ['--add-data', f'{bundle}{sep}etd_runtime/production-model',
                      '--paths', str(anchor_dir), '--hidden-import', 'etd_production_anchor_f05']
    if args.academic_candidate:
        from stage_academic_candidate import stage
        bundle = OUT.parent / 'academic-candidate'
        if bundle.is_symlink():
            raise SystemExit('Unsafe academic staging directory')
        if bundle.exists():
            shutil.rmtree(bundle)
        proof = stage(args.academic_candidate, bundle)
        import json
        (OUT.parent / 'academic-candidate-proof.json').write_text(json.dumps(proof, indent=2), encoding='utf-8')
        cmd[-1:-1] = ['--add-data', f'{bundle}{sep}etd_runtime/r10-academic-candidate']
    subprocess.run(cmd, cwd=ROOT, check=True)
    exe = OUT / 'etd-local-api' / ('etd-local-api.exe' if os.name == 'nt' else 'etd-local-api')
    if not exe.is_file() or exe.stat().st_size == 0:
        raise SystemExit('PyInstaller did not create the expected executable; no release may be produced')
    print(f'Backend build artifact created: {exe}')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
