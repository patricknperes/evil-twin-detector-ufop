#!/usr/bin/env python3
"""Static-only phase gate: no server startup, migration execution, or device scan."""

import ast
import json
import sys
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = (
    "services/local-api/app/etd_local_api/__main__.py",
    "services/local-api/app/etd_local_api/api.py",
    "services/local-api/app/etd_local_api/db.py",
    "services/local-api/app/etd_local_api/models.py",
    "services/local-api/app/etd_local_api/repositories.py",
    "services/local-api/migrations/versions/0001_initial.py",
    "apps/desktop/electron/main.ts",
    "apps/desktop/electron/preload.ts",
    "apps/desktop/renderer/src/App.tsx",
    "apps/desktop/renderer/index.html",
)


def main():
    missing = [name for name in REQUIRED if not (ROOT / name).is_file()]
    if missing:
        raise SystemExit(f"Missing phase 01 files: {missing}")
    python_files = [p for p in ROOT.rglob("*.py") if not any(
        part in {".venv", "node_modules"} for part in p.parts)]
    for file in python_files:
        ast.parse(file.read_text(encoding="utf-8"), filename=str(file))
    for path in ROOT.rglob("*.json"):
        if "node_modules" not in path.parts:
            json.loads(path.read_text(encoding="utf-8"))
    migration = (ROOT / "services/local-api/migrations/versions/0001_initial.py").read_text()
    for name in ("local_scan", "wifi_observation", "analysis_result", "trusted_network_reference"):
        if f'"{name}"' not in migration:
            raise SystemExit(f"Missing migration table: {name}")
    if not documentation_layout_valid(ROOT):
        raise SystemExit("README must not be present before the final ZIP")
    print(f"Phase 01 static checks OK: {len(python_files)} Python files, JSON, migration, desktop files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
