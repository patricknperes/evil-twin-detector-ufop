#!/usr/bin/env python3
"""Phase 04 static integrity checker. Does not train, run tests or start applications."""
from __future__ import annotations

import ast
import json
import sys
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = [
    "research/features/feature_schema.json", "research/features/extraction.py",
    "research/training/approval.schema.json", "research/training/gates.py",
    "research/training/experiments.py", "research/training/requirements-science.txt",
    "research/evaluation/metrics.py", "research/evaluation/diagnostics.py",
    "research/evaluation/sealed_test.py", "research/evaluation/test_authorization.schema.json",
    "scripts/ml_cli.py", "tests/scientific/test_feature_engineering.py",
    "tests/scientific/test_normal_metrics.py", "tests/scientific/test_training_gates.py",
    "config/phase04-state.json",
]


def main() -> int:
    missing = [file for file in REQUIRED if not (ROOT / file).is_file()]
    if missing:
        raise SystemExit("Phase 04 missing artifacts: " + repr(missing))
    count = 0
    for path in ROOT.rglob("*.py"):
        if any(part in {".venv", "venv", "__pycache__"} for part in path.parts):
            continue
        ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        count += 1
    for path in ROOT.rglob("*.json"):
        if "node_modules" not in path.parts:
            json.loads(path.read_text(encoding="utf-8"))
    from jsonschema import Draft202012Validator
    for name in ("research/training/approval.schema.json", "research/evaluation/test_authorization.schema.json"):
        Draft202012Validator.check_schema(json.loads((ROOT / name).read_text(encoding="utf-8")))
    spec = json.loads((ROOT / "research/features/feature_schema.json").read_text(encoding="utf-8"))
    if len(spec["profiles"]) < 3:
        raise SystemExit("Missing expected independent feature profiles")
    if any(value["production_ready"] for value in spec["profiles"].values()):
        raise SystemExit("Cannot mark experimental profiles production ready without verified models")
    if not documentation_layout_valid(ROOT):
        raise SystemExit("No intermediate README files permitted")
    for directory in ("research/artifacts", "research/datasets/raw", "research/datasets/processed",
                      "research/datasets/approvals", "research/datasets/splits"):
        dest = ROOT / directory
        if dest.exists() and any(dest.rglob("*")):
            raise SystemExit("Private research data or results unexpectedly in source tree: " + directory)
    state = json.loads((ROOT / "config/phase04-state.json").read_text(encoding="utf-8"))
    if state["model_fitted"] or state["normal_test_evaluated"]:
        raise SystemExit("Cannot claim science execution without approved real source")
    print(f"Phase 04 static checks passed: {count} Python ASTs, JSON and schemas; no model/research data shipped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
