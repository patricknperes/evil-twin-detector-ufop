#!/usr/bin/env python3
"""Research-only dataset governance CLI, deliberately separate from production services."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "research" / "datasets"))

from pipeline.acquisition import acquire_zenodo_lite
from pipeline.probe import probe_zip
from pipeline.quality import prepare
from pipeline.records import DatasetSchemaError
from pipeline.splits import plan_split, store_split


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Audit/acquire/prepare Wi-Fi research files without training or claims of normality")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("catalog", help="List research candidates and scientific release gates")
    fetch = sub.add_parser("fetch-zenodo-lite", help="Local-only, opt-in acquisition from official Zenodo record")
    fetch.add_argument("--raw-dir", type=Path, default=ROOT / "research/datasets/raw")
    fetch.add_argument("--acknowledge-license", action="store_true")
    fetch.add_argument("--acknowledge-privacy", action="store_true")
    probe = sub.add_parser("probe-zip", help="Inspect member paths safely; do not extract")
    probe.add_argument("--source", type=Path, required=True)
    audit = sub.add_parser("prepare", help="Pseudonymize explicitly mapped CSV/JSONL; no automatic normality approval")
    audit.add_argument("--source", type=Path, required=True)
    audit.add_argument("--mapping", type=Path, required=True)
    audit.add_argument("--output", type=Path, required=True)
    audit.add_argument("--max-rows", type=int, default=5_000_000)
    split = sub.add_parser("split", help="Plan strict group-disjoint folds on prepared records")
    split.add_argument("--prepared", type=Path, required=True)
    split.add_argument("--output-dir", type=Path, required=True)
    return p


def main() -> int:
    args = parser().parse_args()
    try:
        if args.command == "catalog":
            sources = json.loads((ROOT / "research/datasets/catalog/sources.json").read_text(encoding="utf-8"))
            result = [{"id": item["dataset_id"], "country": item["country"],
                       "assessment": item["assessment"], "training_status": item["training_status"]}
                      for item in sources["sources"]]
        elif args.command == "fetch-zenodo-lite":
            result = acquire_zenodo_lite(args.raw_dir, acknowledge_license=args.acknowledge_license,
                                         acknowledge_privacy=args.acknowledge_privacy)
        elif args.command == "probe-zip":
            result = probe_zip(args.source)
        elif args.command == "prepare":
            value = os.getenv("ETD_DATASET_PSEUDONYM_KEY", "")
            if len(value) != 64 or any(x not in "0123456789abcdefABCDEF" for x in value):
                raise DatasetSchemaError("ETD_DATASET_PSEUDONYM_KEY must be a private 64-character hex key")
            if args.max_rows < 1 or args.max_rows > 5_000_000:
                raise DatasetSchemaError("max-rows must be between 1 and 5 million")
            result = prepare(args.source, args.mapping, args.output, bytes.fromhex(value), max_rows=args.max_rows)
        else:
            plan = plan_split(args.prepared)
            store_split(plan, args.output_dir)
            result = {k: v for k, v in plan.items() if k != "assignment"}
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return 0
    except (DatasetSchemaError, ValueError, OSError, json.JSONDecodeError) as exc:
        print(f"BLOQUEADO: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
