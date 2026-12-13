#!/usr/bin/env python3
"""Explicit operator-driven installation of manifest-verified real binaries.

This helper is ONLY to be used during Phase 15 after permission and hardware
checks. No silent installations, privileged background actions, or unsigned
release claims. AppImage can be run manually without installing system packages.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path


def checksum(path: Path) -> str:
    h=hashlib.sha256()
    with path.open('rb') as f:
        for part in iter(lambda:f.read(1024*1024),b''):h.update(part)
    return h.hexdigest()


def main() -> int:
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest',type=Path,required=True)
    parser.add_argument('--artifact',type=Path,required=True)
    parser.add_argument('--confirm-install',action='store_true',required=True)
    args=parser.parse_args()
    manifest_path=args.manifest.resolve()
    artifact=args.artifact.resolve()
    if not artifact.is_file():raise SystemExit('Artifact not found')
    details=json.loads(manifest_path.read_text())
    matching=[item for item in details.get('artifacts',[]) if (manifest_path.parent/item['relative_path']).resolve()==artifact]
    if len(matching)!=1 or checksum(artifact)!=matching[0]['sha256']:
        raise SystemExit('Artifact is missing from release manifest or its digest differs')
    if details.get('signature_verification')!='VERIFIED':
        # Hash verification proves artifact identity, not publisher trust/signature.
        print('Notice: code signing is not verified by this inventory; install only if you trust the distributor.')
    suffix=artifact.suffix
    if suffix=='.apk':
        if not os.environ.get('ANDROID_HOME') and not os.environ.get('ANDROID_SDK_ROOT'):
            raise SystemExit('Android SDK/ADB not available')
        cmd=['adb','install','-r',str(artifact)]
    elif suffix=='.exe' and sys.platform=='win32':
        cmd=[str(artifact)]  # Interactive NSIS wizard; no silent unattended installation.
    elif suffix=='.deb' and sys.platform.startswith('linux'):
        cmd=['sudo','apt','install',str(artifact)]  # Interactive permission prompt.
    elif suffix=='.AppImage' and sys.platform.startswith('linux'):
        raise SystemExit('AppImage is portable; mark executable and launch it manually, no system installation required')
    else:
        raise SystemExit('Unsupported artifact/host combination')
    subprocess.run(cmd,check=True)
    return 0

if __name__=='__main__':
    raise SystemExit(main())
