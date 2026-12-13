#!/usr/bin/env python3
"""Perform Fase 00 static checks without launching application services."""

import json
import os
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    ".gitignore", ".env.example", "package.json", "package-lock.json",
    "pyproject.toml", "tsconfig.base.json", "apps/desktop/package.json",
    "apps/android/package.json", "packages/contracts/package.json",
    "packages/contracts/src/index.ts", "packages/contracts/python/evil_twin_contracts/models.py",
    "config/architecture.json", "config/requirements.json",
    "research/datasets/manifests/manifest.schema.json",
)


def main() -> int:
    missing = [file for file in FILES if not (ROOT / file).is_file()]
    documentation = [] if documentation_layout_valid(ROOT) else ["invalid README layout"]
    # Dependencies are installed locally and are not project source files.
    dependency_dirs = {ROOT / ".venv", ROOT / "node_modules"}
    dependency_dirs.update(ROOT / workspace / "node_modules" for workspace in (
        "apps/desktop", "apps/android", "packages/contracts",
    ))
    leaks = []
    for directory, subdirs, filenames in os.walk(ROOT, followlinks=False):
        parent = Path(directory)
        subdirs[:] = [name for name in subdirs if parent / name not in dependency_dirs]
        leaks.extend(
            parent / name for name in filenames
            if Path(name).suffix.lower() in {".key", ".pem", ".sqlite", ".db"}
        )
    if missing or documentation or leaks:
        print(f"Missing: {missing}; README layout violation: {documentation}; unsafe files: {leaks}")
        return 1
    for path in (ROOT / "config").glob("*.json"):
        json.loads(path.read_text(encoding="utf-8"))
    requirements = json.loads((ROOT / "config" / "requirements.json").read_text(encoding="utf-8"))
    ids = [entry["id"] for entry in requirements["improvements"]]
    if ids != [f"M{i:02d}" for i in range(1, 16)]:
        print("Unexpected improvement ids or order")
        return 1
    print(f"Static structure: OK ({len(FILES)} required files, 15 tracked improvements)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
