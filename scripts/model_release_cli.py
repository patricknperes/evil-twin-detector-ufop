#!/usr/bin/env python3
"""Explicitly pin or deactivate an independently reviewed local scientific release.

Do not use with arbitrary downloads: joblib/pickle can execute code on load.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from etd_local_api.inference import PIN_FILE, ModelGateError, sha256, validate_release_for_promotion


def main() -> int:
    parser = argparse.ArgumentParser(description='Manage explicitly approved desktop model releases')
    parser.add_argument('--data-dir', required=True, type=Path)
    subs = parser.add_subparsers(dest='operation', required=True)
    pin = subs.add_parser('pin')
    pin.add_argument('--release-dir', type=Path, required=True)
    pin.add_argument('--expected-manifest-sha256', required=True)
    pin.add_argument('--acknowledge-joblib-risk', action='store_true')
    pin.add_argument('--validation-evidence', type=Path, required=True,
                     help='Local reviewer evidence JSON, never generated automatically')
    subs.add_parser('deactivate')
    subs.add_parser('status')
    args = parser.parse_args()
    if not args.data_dir.is_absolute():
        parser.error('--data-dir must be absolute')
    data_dir = args.data_dir.resolve()
    data_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    pin_path = data_dir / PIN_FILE
    if pin_path.is_symlink():
        parser.error('Pinned release record must not be a symlink')
    if args.operation == 'pin':
        if not args.acknowledge_joblib_risk or not args.release_dir.is_absolute():
            parser.error('Explicit joblib trust acknowledgement and absolute release path required')
        try:
            evidence = json.loads(args.validation_evidence.read_text(encoding='utf-8'))
            if not isinstance(evidence, dict) or evidence.get('release_manifest_sha256') != args.expected_manifest_sha256 or evidence.get('desktop_scientifically_reviewed') is not True or not evidence.get('reviewer'):
                parser.error('Independent desktop review evidence missing or mismatched')
            manifest, names, profile = validate_release_for_promotion(
                args.release_dir, args.expected_manifest_sha256)
            if pin_path.exists():
                parser.error('Deactivate the old release before pinning a new one')
            tmp = pin_path.with_name(pin_path.name + '.pending')
            if tmp.exists() or tmp.is_symlink():
                parser.error('Stale temporary model pin exists')
            with tmp.open('x', encoding='utf-8') as stream:
                json.dump({'release_dir': str(args.release_dir.resolve()),
                           'manifest_sha256': args.expected_manifest_sha256}, stream, indent=2)
                stream.flush()
                os.fsync(stream.fileno())
            if os.name != 'nt':
                tmp.chmod(0o600)
            os.replace(tmp, pin_path)
            print(json.dumps({'status': 'PINNED_NOT_RUNTIME_VALIDATED', 'model_id': manifest.model_id,
                              'feature_count': len(names), 'profile': profile}))
        except ModelGateError as exc:
            parser.error(f'Release rejected: {exc.code}')
    elif args.operation == 'deactivate':
        pin_path.unlink(missing_ok=True)
        print(json.dumps({'status': 'DEACTIVATED'}))
    else:
        if not pin_path.exists():
            print(json.dumps({'status': 'NO_MODEL_PIN'}))
        else:
            print(json.dumps({'status': 'MODEL_PIN_PRESENT', 'pin_sha256': sha256(pin_path)}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
