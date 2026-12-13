"""Stage the frozen R10 candidate for private academic evaluation only."""
from __future__ import annotations
import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'services/local-api/app'), str(ROOT / 'packages/contracts/python'), str(ROOT)]
from etd_local_api import experimental_candidate as candidate


def stage(source: Path, destination: Path):
    source = source.absolute()
    if destination.exists() or destination.is_symlink():
        raise ValueError('Academic staging must be a new directory')
    # Only allow the pinned artifact bytes. Never copy unrelated model or research files.
    raw = candidate.read_verified(source)
    inventory = (source / 'inventory.json').read_bytes()
    if hashlib.sha256(inventory).hexdigest() != candidate.INVENTORY_HASH:
        raise ValueError('Candidate inventory changed during staging')
    destination.mkdir(parents=True)
    try:
        for name, data in {**raw, 'inventory.json': inventory}.items():
            (destination / name).write_bytes(data)
        return candidate.runtime_check(destination.absolute())
    except BaseException:
        shutil.rmtree(destination)
        raise

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', type=Path, required=True, help='Original private R10 candidate directory')
    args = parser.parse_args()
    print(json.dumps(candidate.runtime_check(args.check.absolute()), indent=2, allow_nan=False))
