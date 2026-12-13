#!/usr/bin/env python3
"""Write/check SHA-256 inventory of actual emitted installers, AppImages, DEBs or APKs."""
from __future__ import annotations
import argparse
import hashlib
import json
import os
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUFFIXES = {'.exe','.AppImage','.deb','.apk'}


def checksum(file: Path) -> str:
    h = hashlib.sha256()
    with file.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def make_inventory(directory: Path, target: str, output: Path) -> dict:
    if not directory.is_dir():
        raise ValueError('No release output directory exists')
    # Only finished top-level distribution files, never unpacked app internals.
    candidates = sorted(f for f in directory.iterdir() if f.is_file() and f.suffix in SUFFIXES)
    if not candidates:
        raise ValueError('No real release binaries were created; refusing to fabricate a manifest')
    def valid_format(file: Path) -> bool:
        with file.open('rb') as stream:
            magic = stream.read(64)
            if file.suffix == '.exe':
                if len(magic) < 64 or magic[:2] != b'MZ': return False
                stream.seek(int.from_bytes(magic[60:64], 'little'))
                return stream.read(4) == b'PE\0\0'
            if file.suffix == '.AppImage': return magic[:4] == b'\x7fELF'
            if file.suffix == '.deb': return magic.startswith(b'!<arch>\n')
            if file.suffix == '.apk':
                if not zipfile.is_zipfile(file): return False
                with zipfile.ZipFile(file) as archive:
                    return {'AndroidManifest.xml','classes.dex'}.issubset(archive.namelist())
            return False
    invalid=[file.name for file in candidates if not valid_format(file)]
    if invalid:
        raise ValueError('Invalid binary container header, refusing release inventory: '+', '.join(invalid))
    records = [{'relative_path':f.relative_to(directory).as_posix(), 'size_bytes': f.stat().st_size,
                'sha256': checksum(f)} for f in candidates if f.stat().st_size > 0]
    if not records or any(Path(item['relative_path']).is_absolute() for item in records):
        raise ValueError('Release inventory is incomplete')
    data = {'manifest_version': 1, 'target': target, 'artifact_count': len(records),
            'source_date_epoch': os.environ.get('SOURCE_DATE_EPOCH'),
            'signature_verification': 'NOT_VERIFIED_BY_THIS_SCRIPT',
            'functional_validation': 'NOT_EXECUTED', 'artifacts': records}
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    return data


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, required=True)
    parser.add_argument('--target', choices=('windows','linux','android'), required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    result = make_inventory(args.directory.resolve(), args.target, args.output.resolve())
    print(f'Inventory created for {result["artifact_count"]} real release artifacts')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
