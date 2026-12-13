#!/usr/bin/env python3
"""Static phase-02 gate; deliberately does not run a scanner, service or test suite."""

import ast
import json
import sys
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT = Path(__file__).resolve().parents[1]
NEEDED = (
    "services/local-api/app/etd_local_api/collectors/base.py",
    "services/local-api/app/etd_local_api/collectors/linux.py",
    "services/local-api/app/etd_local_api/collectors/windows.py",
    "services/local-api/app/etd_local_api/collectors/normalization.py",
    "services/local-api/app/etd_local_api/scanner.py",
    "tests/fixtures/collectors/nmcli_wifi_list.txt",
    "tests/unit/test_native_collector_parsers.py",
    "tests/unit/test_scanner_coordinator.py",
    "config/phase02-state.json",
)


def main() -> int:
    missing = [name for name in NEEDED if not (ROOT / name).is_file()]
    if missing:
        raise SystemExit(f"Missing Fase 02 files: {missing}")
    for file in ROOT.rglob("*.py"):
        if not any(name in file.parts for name in ("__pycache__", ".venv")):
            ast.parse(file.read_text(encoding="utf-8"), filename=str(file))
    for file in ROOT.rglob("*.json"):
        if "node_modules" not in file.parts:
            json.loads(file.read_text(encoding="utf-8"))
    if not documentation_layout_valid(ROOT):
        raise SystemExit("No README allowed until final phase")
    sys.path.insert(0, str(ROOT / "packages" / "contracts" / "python"))
    sys.path.insert(0, str(ROOT / "services" / "local-api" / "app"))
    from etd_local_api.api import create_app
    from etd_local_api.settings import Settings
    app = create_app(Settings("127.0.0.1", 65530, "x" * 48, Path("/tmp/etd-static-only")))
    declared = {(method, route.path) for route in app.routes for method in getattr(route, "methods", ())}
    for method, route in (
        ("GET", "/api/v1/scanner/interfaces"),
        ("GET", "/api/v1/scanner/status"),
        ("POST", "/api/v1/scanner/scans"),
        ("POST", "/api/v1/scanner/scans/{scan_id}/cancel"),
        ("PUT", "/api/v1/scanner/periodic"),
    ):
        if (method, route) not in declared:
            raise SystemExit(f"Unregistered scan route: {method} {route}")
    print("Phase 02 static checks passed: files, AST, JSON, registered routes (no hardware execution)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
