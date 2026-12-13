#!/usr/bin/env python3
"""Inspect one authenticated PILOT export against a clean source checkout."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from research.datasets.pipeline.qualification import qualify_pilot


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--exports-root', required=True, type=Path)
    parser.add_argument('--session', required=True)
    parser.add_argument('--output', type=Path, help='Optional new private report outside repository')
    args = parser.parse_args()
    try:
        def git(*argv):
            return subprocess.check_output(['git', '--no-optional-locks', *argv], cwd=ROOT, timeout=10).decode('ascii').strip()
        commit = git('rev-parse', '--verify', 'HEAD')
        if git('status', '--porcelain', '--untracked-files=normal') or git('rev-parse', '--verify', 'HEAD') != commit:
            raise ValueError('Qualification requires a clean stable Git checkout')
        key = bytes.fromhex(os.environ.get('ETD_DATASET_PSEUDONYM_KEY', ''))
        result = qualify_pilot(args.exports_root, args.session, key, commit)
        payload = json.dumps(result, ensure_ascii=True, indent=2, allow_nan=False) + '\n'
        if args.output:
            output = args.output.resolve()
            if output.is_relative_to(ROOT):
                raise ValueError('Private qualification receipt must be outside repository')
            with output.open('x', encoding='utf-8') as stream:
                stream.write(payload)
        print(payload, end='')
        return 0 if not result['failed_checks'] else 2
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
        # Avoid exposing paths, raw data or key material through error payloads.
        print('QUALIFICATION_BLOCKED: invalid input, checkout, key, export or output; check local evidence.', file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
