#!/usr/bin/env python3
"""Static Phase-03 gate; does not run scientific scripts, tests or applications."""

import ast
import json
import sys
from pathlib import Path

from readme_policy import documentation_layout_valid

ROOT = Path(__file__).resolve().parents[1]
NEEDED = (
    "research/datasets/catalog/sources.json",
    "research/datasets/catalog/platform_feature_matrix.json",
    "research/datasets/catalog/source_review.schema.json",
    "research/datasets/mappings/flat_wifi.mapping.schema.json",
    "research/datasets/pipeline/__init__.py",
    "research/datasets/pipeline/records.py",
    "research/datasets/pipeline/quality.py",
    "research/datasets/pipeline/splits.py",
    "research/datasets/pipeline/acquisition.py",
    "research/datasets/pipeline/probe.py",
    "scripts/datasets_cli.py",
    "tests/unit/test_dataset_governance.py",
    "config/phase03-state.json",
)


def main() -> int:
    missing = [name for name in NEEDED if not (ROOT / name).is_file()]
    if missing:
        raise SystemExit(f"Missing research deliverables: {missing}")
    for path in ROOT.rglob("*.py"):
        if not any(part in (".venv", "__pycache__") for part in path.parts):
            ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    for path in ROOT.rglob("*.json"):
        if "node_modules" not in path.parts:
            json.loads(path.read_text(encoding="utf-8"))
    cat = json.loads((ROOT / NEEDED[0]).read_text(encoding="utf-8"))
    if len(cat["sources"]) < 3 or not any(source["country"] == "BR" for source in cat["sources"]):
        raise SystemExit("Brazilian sources not inventoried")
    if any(source["training_status"] != "BLOCKED" for source in cat["sources"]):
        raise SystemExit("Unexpected training approval without inspected data")
    if any(source["checksum_sha256"] is not None for source in cat["sources"]):
        raise SystemExit("Hash assigned to unacquired original data")
    if (ROOT / "research" / "datasets" / "raw").exists() and any((ROOT / "research" / "datasets" / "raw").iterdir()):
        raise SystemExit("Raw input must never be shipped")
    if (ROOT / "research" / "datasets" / "processed").exists() and any((ROOT / "research" / "datasets" / "processed").iterdir()):
        raise SystemExit("Processed private data must never be shipped")
    if not documentation_layout_valid(ROOT):
        raise SystemExit("READMEs may be added only with final ZIP")
    try:
        import jsonschema
        schema = json.loads((ROOT / "research/datasets/catalog/source_review.schema.json").read_text())
        jsonschema.Draft202012Validator.check_schema(schema)
        jsonschema.Draft202012Validator(schema).validate(cat)
        mapping_schema = json.loads((ROOT / "research/datasets/mappings/flat_wifi.mapping.schema.json").read_text())
        jsonschema.Draft202012Validator.check_schema(mapping_schema)
    except ImportError:
        print("JSON schema syntax loaded; jsonschema dependency absent, deep validation pending")
    print("Phase 03 static checks passed: Python AST, JSON catalogs, training blocks and no private data")
    return 0


if __name__ == "__main__":
    sys.exit(main())
