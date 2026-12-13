#!/usr/bin/env python3
"""Reproducible NON-RELEASE exploratory experiment on three local Wi-Fi sessions.

A+B are used to fit two models; C is a distance-shift probe from the SAME
hotspot/environment, never an independent validation or an attack test.
No persisted models, approved thresholds, attack metrics, or access to the app.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from statistics import mean, pstdev

import numpy as np
import sklearn
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from research.features.extraction import (
    extract_legacy_exploratory_features,
    read_schema,
)
from research.training.experiments import _model, _score
from scripts.verify_local_export import VerificationError, verify_export

FEATURE_PROFILE = "radio_frequency_v1"
FILES = {
    "A": "lab_celular_01_intel_periodic_01.jsonl",
    "B": "lab_celular_01_sessao_b.jsonl",
    "C": "lab_celular_01_sessao_c.jsonl",
}


class ExploratoryError(ValueError):
    pass


def _load_session(path: Path) -> tuple[list[dict], dict]:
    if not path.is_file() or path.stat().st_size > 8 * 1024 * 1024:
        raise ExploratoryError(f"Missing or oversized private session file: {path.name}")
    try:
        checked = verify_export(path)
    except (VerificationError, OSError, ValueError, json.JSONDecodeError) as exc:
        raise ExploratoryError(f"Export verification failed for {path.name}: {exc}") from exc
    if checked["integrity"] not in {"OK", "LEGACY_WINDOWS_CRLF_MATCH"}:
        raise ExploratoryError("Unverified export integrity")
    if checked["training_status"] != "BLOCKED" or checked["normality_evidence"] != "UNVERIFIED":
        raise ExploratoryError("Unexpected dataset scientific-governance state")
    with path.open("r", encoding="utf-8") as file:
        try:
            rows = [json.loads(line) for line in file if line.strip()]
        except (ValueError, json.JSONDecodeError) as exc:
            raise ExploratoryError(f"Invalid JSONL for {path.name}") from exc
    if len(rows) != 10:
        raise ExploratoryError(f"Expected exactly ten experimental observations in {path.name}")
    for record in rows:
        if (not isinstance(record, dict) or record.get("normality_label") != "unverified"
                or record.get("training_approved") is not False
                or record.get("source_platform") != "WINDOWS"):
            raise ExploratoryError("Source contains data outside the permitted exploratory/unverified scope")
        if "SCAN_FRESHNESS_NOT_VERIFIED" not in record.get("quality_flags", []):
            raise ExploratoryError("Freshness limitation unexpectedly absent from experimental source")
        if record.get("dataset_id") != "etd_local_observations_unverified_v1":
            raise ExploratoryError("Unexpected dataset identifier")
    digests = [row.get("record_digest") for row in rows]
    if None in digests or len(set(digests)) != len(digests):
        raise ExploratoryError("Repeated or missing record digests")
    if len({row.get("session_digest") for row in rows}) != len(rows):
        raise ExploratoryError("Expected one scan/session identifier per collected observation")
    if len({row.get("environment_digest") for row in rows}) != 1:
        raise ExploratoryError("Multiple environments inside one experimental session")
    if len({row.get("ap_digest") for row in rows}) != 1:
        raise ExploratoryError("Multiple BSSID pseudonyms inside one experimental session")
    return rows, checked


def _feature_matrix(
    rows: list[dict],
    names: list[str],
) -> np.ndarray:

    extracted = extract_legacy_exploratory_features(
        rows
    )

    if any(
        row.eligibility != "ELIGIBLE"
        for row in extracted
    ):
        raise ExploratoryError(
            "At least one record is technically "
            "ineligible for radio_frequency_v1"
        )

    matrix = np.asarray(
        [
            [row.values[name] for name in names]
            for row in extracted
        ],
        dtype=np.float64,
    )

    if (
        matrix.shape != (10, len(names))
        or not np.isfinite(matrix).all()
    ):
        raise ExploratoryError(
            "Invalid feature matrix"
        )

    return matrix


def _description(scores: np.ndarray) -> dict:
    vals = np.asarray(scores, dtype=np.float64).reshape(-1)
    if not len(vals) or not np.isfinite(vals).all():
        raise ExploratoryError("Nonfinite anomaly scores")
    return {
        "count": int(vals.size),
        "mean_anomaly_score": float(vals.mean()),
        "min_anomaly_score": float(vals.min()),
        "max_anomaly_score": float(vals.max()),
    }


def analyze(directory: Path) -> dict:
    all_records = {}
    file_checks = {}
    for name, filename in FILES.items():
        records, checked = _load_session(directory / filename)
        all_records[name], file_checks[name] = records, checked
    # Direct comparability of pseudonyms needs the SAME HMAC key. Different
    # BSSIDs are additionally expected for C; never interpret as an attack.
    features = read_schema()["profiles"][FEATURE_PROFILE]["features"]
    matrices = {s: _feature_matrix(rows, features) for s, rows in all_records.items()}
    training = np.vstack((matrices["A"], matrices["B"]))
    nonconstant = [name for i, name in enumerate(features) if np.ptp(training[:, i]) > 1e-12]
    constant = [name for name in features if name not in nonconstant]
    results = {}
    for algorithm in ("OneClassSVM", "IsolationForest"):
        scaler = StandardScaler().fit(training)
        model = _model(algorithm).fit(scaler.transform(training))
        score_train = _score(model, scaler.transform(training))
        scored = {s: _score(model, scaler.transform(x)) for s, x in matrices.items()}
        results[algorithm] = {
            "scores": {s: _description(scores) for s, scores in scored.items()},
            "train_A_B": _description(score_train),
            "C_above_max_training_score_count": int((scored["C"] > score_train.max()).sum()),
            "comparison_note": (
                "Score scales differ between algorithms. C is a same-environment, "
                "different-distance probe, NOT independent validation, not attacks."
            ),
        }
    sessions = {}
    for name, records in all_records.items():
        rssi = [float(r["rssi_dbm"]) for r in records]
        sessions[name] = {
            "count": len(records),
            "rssi_mean_dbm": float(mean(rssi)),
            "rssi_sd_dbm_population": float(pstdev(rssi)),
            "rssi_min_dbm": min(rssi), "rssi_max_dbm": max(rssi),
            "channels": sorted({r["channel"] for r in records}),
            "frequencies_mhz": sorted({r["frequency_mhz"] for r in records}),
            "security_protocols": sorted({r["security_protocol"] for r in records}),
            "file_integrity": file_checks[name]["integrity"],
            "export_sha256": file_checks[name]["reported_sha256"],
        }
    return {
        "experiment_type": "NON_RELEASE_EXPLORATORY_COMPUTATIONAL_DEMO",
        "freshness_policy": "LEGACY_EXPLORATORY_UNVERIFIED_ONLY",
        "status": "IMPLEMENTADO_NAO_VALIDADO",
        "training_approved": False,
        "model_persisted": False,
        "model_activated": False,
        "normality_evidence": "UNVERIFIED",
        "attack_ground_truth": False,
        "independent_validation": False,
        "training_sessions": ["A", "B"],
        "probe_session": "C",
        "training_rows": int(len(training)),
        "feature_profile": FEATURE_PROFILE,
        "features": features,
        "varying_features_in_training": nonconstant,
        "constant_features_in_training": constant,
        "sessions": sessions,
        "model_comparison": results,
        "versions": {"sklearn": sklearn.__version__, "numpy": np.__version__},
        "limitations": [
            "Only one physical hotspot/environment, with ten repeated scans per session",
            "RSSI is distance-sensitive; constant channel/frequency during this experiment",
            "All records have SCAN_FRESHNESS_NOT_VERIFIED",
            "BSSID changed in C; physical AP identity is operator-declared, not independently verified",
            "C scores cannot estimate attack detection or normal false alarm rate",
            "No model, threshold, scaler or scientific approval artifact is created",
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="NO-RELEASE OCSVM vs IsolationForest, hotspot A/B/C")
    parser.add_argument("--data-dir", type=Path, default=Path("research/datasets/processed"),
                        help="Folder containing the three private pseudonymous JSONL exports")
    parser.add_argument("--output", type=Path, help="Optional new private JSON report; never overwritten")
    args = parser.parse_args()
    try:
        result = analyze(args.data_dir)
        report = json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
        if args.output is not None:
            target = args.output.resolve()
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("x", encoding="utf-8", newline="\n") as file:
                file.write(report)
        print(report)
    except (ExploratoryError, FileExistsError, OSError, ValueError) as exc:
        print(f"EXPLORATORY_BLOCKED: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
