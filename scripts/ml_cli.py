#!/usr/bin/env python3
"""Research ML CLI; only real, independently approved normal observations may be fitted.

Examples and required flags: `python scripts/ml_cli.py train --help`, `... evaluate-normal --help`.
Generated private artifacts are never included in phase ZIPs.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Scientific training with fail-closed source governance")
    command = parser.add_subparsers(dest="command", required=True)
    for action in ("train", "evaluate-normal", "evaluate-labeled"):
        p = command.add_parser(action, help="Train on documented normal only" if action == "train"
                               else "Open sealed normal test with explicit independent authorization")
        p.add_argument("--records", type=Path, required=True, help="Pseudonymized real prepared JSONL")
        p.add_argument("--quality", type=Path, required=True, help="Actual source quality audit JSON")
        p.add_argument("--manifest", type=Path, required=True, help="Actual dataset provenance manifest")
        p.add_argument("--approval", type=Path, required=True, help="Reviewed and approved normality evidence")
        p.add_argument("--split-dir", type=Path, required=True, help="Strict group-separated split directory")
        p.add_argument("--output-dir", type=Path, required=True, help="New immutable private output directory")
        if action == "train":
            p.add_argument("--profile", required=True, choices=("radio_core_v1", "radio_frequency_v1", "contextual_v1"))
            p.add_argument("--target-normal-far", type=float, default=0.05)
        else:
            p.add_argument("--release-dir", type=Path, required=True)
            p.add_argument("--trust-local-joblib", action="store_true")
            if action == "evaluate-normal":
                p.add_argument("--authorization", type=Path, required=True)
            else:
                p.add_argument("--labeled-records", type=Path, required=True)
                p.add_argument("--labeled-quality", type=Path, required=True)
                p.add_argument("--review", type=Path, required=True)
    command.add_parser("profiles", help="Show candidate feature profiles without training")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if args.command == "profiles":
        from research.features.extraction import read_schema
        result = read_schema()["profiles"]
    else:
        try:
            if args.command == "train":
                from research.training.experiments import train_release
                result = train_release(
                    records=args.records, quality=args.quality, manifest=args.manifest,
                    approval=args.approval, split_dir=args.split_dir, output_dir=args.output_dir,
                    profile=args.profile, target_normal_false_alert=args.target_normal_far)
            elif args.command == "evaluate-labeled":
                from research.evaluation.labeled_test import evaluate_labeled
                result = evaluate_labeled(records=args.records, quality=args.quality, manifest=args.manifest,
                    approval=args.approval, split_dir=args.split_dir, release_dir=args.release_dir,
                    labeled_records=args.labeled_records, labeled_quality=args.labeled_quality,
                    review_path=args.review, output=args.output_dir / "labeled_test_evaluation.json",
                    trust_local_joblib=args.trust_local_joblib)
            else:
                from research.evaluation.sealed_test import evaluate_normal_test
                result = evaluate_normal_test(
                    records=args.records, quality=args.quality, manifest=args.manifest,
                    approval=args.approval, split_dir=args.split_dir, output_dir=args.output_dir,
                    release_dir=args.release_dir, authorization=args.authorization,
                    trust_local_joblib=args.trust_local_joblib)
        except (OSError, ValueError, KeyError, ImportError, RuntimeError) as exc:
            print("BLOQUEADO: " + str(exc), file=sys.stderr)
            return 2
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
