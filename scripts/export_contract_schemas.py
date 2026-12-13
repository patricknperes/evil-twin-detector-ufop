#!/usr/bin/env python3
"""Generate versioned JSON schemas from Pydantic contracts, or compare with committed files."""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages" / "contracts" / "python"))

from evil_twin_contracts.models import CONTRACTS  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    output = ROOT / "packages" / "contracts" / "schemas"
    if not args.check:
        output.mkdir(parents=True, exist_ok=True)
    failures: list[str] = []
    for contract in CONTRACTS:
        path = output / f"{contract.__name__}.schema.json"
        expected = json.dumps(contract.model_json_schema(), ensure_ascii=False, indent=2) + "\n"
        if args.check:
            if not path.exists() or path.read_text(encoding="utf-8") != expected:
                failures.append(path.name)
        else:
            path.write_text(expected, encoding="utf-8")
    if failures:
        print("Schemas missing or stale:", ", ".join(failures), file=sys.stderr)
        return 1
    print("Schema consistency: OK" if args.check else "Contract schemas exported")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
