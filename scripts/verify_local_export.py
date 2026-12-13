#!/usr/bin/env python3
"""Verify the *actual bytes* of an ETD exploratory JSONL export.

Detects the Windows CRLF issue from v12 without modifying or approving data.
No network access, secrets, identifiers or database reads are involved.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path


class VerificationError(ValueError):
    pass


def verify_export(path: Path) -> dict:
    path = path.resolve()
    report_path = path.with_suffix(path.suffix + ".quality.json")
    if not path.is_file() or not report_path.is_file():
        raise VerificationError("Export JSONL or corresponding .quality.json not found")
    report = json.loads(report_path.read_text(encoding="utf-8"))
    if report.get("schema") != "etd-local-observation-export-1.0.0":
        raise VerificationError("Unexpected export report schema")
    expected = report.get("export_sha256", "")
    if not isinstance(expected, str) or len(expected) != 64 or any(c not in "0123456789abcdef" for c in expected.lower()):
        raise VerificationError("Report does not contain a valid SHA-256 hex digest")

    raw_hash = hashlib.sha256()
    lf_hash = hashlib.sha256()
    line_count = 0
    crlf_lines = 0
    all_lines_terminated = True
    with path.open("rb") as stream:
        for line in stream:
            line_count += 1
            raw_hash.update(line)
            if line.endswith(b"\r\n"):
                crlf_lines += 1
                lf_hash.update(line[:-2] + b"\n")
            else:
                lf_hash.update(line)
                if not line.endswith(b"\n"):
                    all_lines_terminated = False
    if line_count == 0 or not all_lines_terminated:
        raise VerificationError("Empty or unterminated JSONL export")
    count = report.get("counts", {}).get("exported")
    if line_count != count:
        raise VerificationError("Export line count differs from quality report")

    actual = raw_hash.hexdigest()
    expected = expected.lower()
    if actual == expected:
        status = "OK"
    elif crlf_lines == line_count and lf_hash.hexdigest() == expected:
        status = "LEGACY_WINDOWS_CRLF_MATCH"
    else:
        raise VerificationError("SHA-256 mismatch: content mismatch or unknown encoding; do not use this export")
    return {
        "integrity": status,
        "records": line_count,
        "actual_file_sha256": actual,
        "reported_sha256": expected,
        "normality_evidence": report.get("normality_evidence"),
        "training_status": report.get("training_status"),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify research export, including legacy Windows CRLF detection")
    parser.add_argument("--input", required=True, type=Path)
    args = parser.parse_args()
    try:
        result = verify_export(args.input)
    except (VerificationError, OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"VERIFICATION_FAILED: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
