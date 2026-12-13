#!/usr/bin/env python3
"""Small real-loopback smoke test with disposable account data and secret.

Requires the Python dependencies to be installed; does not scan Wi-Fi or contact
cloud services. It never reads or changes an existing user's application DB.
"""

from __future__ import annotations

import argparse
from contextlib import contextmanager
import json
import shutil
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]


def _get(url: str, key: str | None = None) -> tuple[int, dict]:
    headers = {'x-etd-runtime-key': key} if key else {}
    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=2) as response:
            return response.status, json.loads(response.read().decode('utf-8'))
    except HTTPError as error:
        return error.code, json.loads(error.read().decode('utf-8'))


@contextmanager
def disposable_directory():
    directory = tempfile.mkdtemp(prefix='etd-phase15-smoke-')
    try:
        yield directory
    finally:
        # Windows file handles (including antivirus) can outlive process.wait briefly.
        # Retry only sharing/permission failures, and never silently ignore cleanup.
        for attempt in range(12):
            try:
                shutil.rmtree(directory)
                break
            except FileNotFoundError:
                if not Path(directory).exists():
                    break
                raise
            except PermissionError:
                if attempt == 11:
                    raise
                time.sleep(0.25 * (attempt + 1))


def main() -> int:
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--backend',type=Path,help='Optional frozen backend executable')
    parser.add_argument('--academic',action='store_true')
    args=parser.parse_args()
    if args.academic and not args.backend:
        parser.error('--academic requires --backend')
    exe=args.backend.resolve(strict=True) if args.backend else None
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
    token = secrets.token_urlsafe(48)
    with disposable_directory() as data_dir:
        env = {k:v for k,v in os.environ.items() if not k.startswith('ETD_') and k not in {'PYTHONPATH','PYTHONHOME'}}
        env['ETD_APP_ENV'] = 'academic' if args.academic else 'production'
        env.update(ETD_API_HOST='127.0.0.1', ETD_API_PORT=str(port),
                   ETD_RUNTIME_TOKEN=token, ETD_DATA_DIR=data_dir)
        local_imports = [str(ROOT / 'packages/contracts/python'),
                         str(ROOT / 'services/local-api/app'), str(ROOT)]
        if exe is None:
            env['PYTHONPATH'] = os.pathsep.join(local_imports)
        process = subprocess.Popen(
            [str(exe)] if exe else [sys.executable, '-m', 'etd_local_api'], cwd=str(exe.parent if exe else ROOT), env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        base = f'http://127.0.0.1:{port}'
        try:
            for _ in range(300 if exe else 60):
                if process.poll() is not None:
                    raise RuntimeError('Local API process terminated before readiness')
                try:
                    health_status, health = _get(base + '/health', token)
                    break
                except (URLError, TimeoutError, ConnectionError):
                    time.sleep(0.1)
            else:
                raise RuntimeError('Local API did not start')
            unauthorized_status, unauthorized = _get(base + '/health')
            scans_status, scans = _get(base + '/api/v1/scans', token)
            runtime_status, runtime = _get(base + '/api/v1/runtime/status', token)
            assert health_status == 200 and health['schema_revision'] == '0008_experimental_results'
            assert unauthorized_status == 401 and unauthorized['error']['code'] == 'ACCESS_DENIED'
            assert scans_status == 200 and scans['total'] == 0
            assert runtime_status == 200 and runtime['database'] == 'ready'
            if args.academic:
                assert runtime['model_available'] is False, 'Official model must remain unavailable in academic build'
            print('LOCAL HTTP SMOKE OK: health 200, unauthorized 401, empty scans 200, runtime 200')
            print('Database schema:', health['schema_revision'])
            print('Model available:', runtime['model_available'])
            print('Scanner available:', runtime['scanner_available'])
        finally:
            process.terminate()
            try:
                process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
