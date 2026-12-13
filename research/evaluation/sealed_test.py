"""Single, explicitly authorized normal-only evaluation after model selection is frozen.

No release is modified. This cannot compute any metric about real attacks.
"""
from __future__ import annotations

import json
import math
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from research.evaluation.metrics import normal_metrics
from research.evaluation.protocol import eligibility_counts, proposed_normal_acceptance
from research.evaluation.grouping import independent_groups
from research.features.extraction import extract_features, read_schema, validate_frozen_policy
from research.features.scoring import score_frozen_rows
from research.training.gates import ScientificGateError, load_json, load_reviewed_development, sha256


from research.training.holdout import guarded, consume, trusted_artifact


@guarded("normal")
def evaluate_normal_test(*, records: Path, quality: Path, manifest: Path, approval: Path,
                         split_dir: Path, release_dir: Path, authorization: Path, output_dir: Path,
                         trust_local_joblib: bool = False) -> dict:
    if trust_local_joblib is not True:
        raise ScientificGateError("Explicit acknowledgement of locally authored joblib trust required")
    if output_dir.exists():
        raise ScientificGateError("Immutable final evaluation output directory already exists")
    model_manifest_path = release_dir / "model_manifest.json"
    model_manifest = load_json(model_manifest_path)
    provenance = load_json(release_dir / "scientific_provenance.json")
    release_feature_schema = release_dir / "feature_schema.json"
    profile = provenance["feature_profile"]
    reviewed = load_reviewed_development(records, quality, manifest, approval, split_dir, profile)
    assert reviewed.development["test_normal_sealed"] is True
    _expected = (
        ("approval_sha256", reviewed.approval_sha256),
        ("records_sha256", reviewed.records_sha256),
        ("development_split_sha256", reviewed.split_sha256),
        ("sealed_test_assignment_sha256", reviewed.sealed_sha256),
        ("feature_schema_sha256", sha256(release_feature_schema)),
    )
    for key, value in _expected:
        if provenance.get(key) != value:
            raise ScientificGateError(f"Frozen release provenance differs on {key}")
    if model_manifest["split_plan_sha256"] != reviewed.split_sha256:
        raise ScientificGateError("Frozen model was not selected with this split")
    for filename, field in (("model.joblib", "model_sha256"), ("scaler.joblib", "scaler_sha256")):
        if sha256(release_dir / filename) != model_manifest[field]:
            raise ScientificGateError("Model/scaler digest differs from frozen release")
    if sha256(release_feature_schema) != sha256(Path(__file__).resolve().parents[1] / "features/feature_schema.json"):
        raise ScientificGateError("Installed feature schema differs from frozen release")
    try:
        feature_names = validate_frozen_policy(model_manifest, provenance, read_schema())
    except ValueError as exc:
        raise ScientificGateError(str(exc)) from exc
    if provenance.get("verified_frequency_band") != reviewed.approval["verified_frequency_band"]:
        raise ScientificGateError("Frozen frequency-band approval differs")
    reviewer = load_json(authorization)
    if (reviewer.get("status") != "AUTHORIZED_SINGLE_FINAL_NORMAL_EVALUATION" or
        reviewer.get("release_manifest_sha256") != sha256(model_manifest_path) or
        reviewer.get("sealed_sha256") != reviewed.sealed_sha256 or
        not isinstance(reviewer.get("reviewer"), str) or len(reviewer["reviewer"].strip()) < 3 or
        not isinstance(reviewer.get("reason"), str) or len(reviewer["reason"].strip()) < 40 or
        not isinstance(reviewer.get("authorized_at_utc"), str)):
        raise ScientificGateError("Independent test requires an explicit reviewer sign-off authorization binding the release")
    try:
        stamp = datetime.fromisoformat(reviewer["authorized_at_utc"].replace("Z", "+00:00"))
        if stamp.tzinfo is None or stamp.utcoffset() is None:
            raise ValueError("Timezone required")
    except ValueError as exc:
        raise ScientificGateError("Invalid test authorization date") from exc
    # Atomic access receipt prevents a second normal-test examination with this split.
    # If evaluation fails after the receipt, the reviewer must explicitly reset the
    # scientific protocol; no silent retries or threshold retuning are permitted.
    receipt_path = split_dir / "TEST_NORMAL_ACCESS_LOCK.json"
    if receipt_path.exists():
        raise ScientificGateError("Sealed normal-test set was already accessed under this split")
    consume(records, split_dir, sha256(model_manifest_path), "normal", sha256(authorization))
    try:
        with receipt_path.open("x", encoding="utf-8") as receipt:
            json.dump({"authorized_at_utc": reviewer["authorized_at_utc"],
                       "authorization_sha256": sha256(authorization),
                       "release_manifest_sha256": sha256(model_manifest_path)}, receipt)
    except FileExistsError as exc:
        raise ScientificGateError("Independent normal-test access already consumed") from exc
    # Logical seal: governance already read the JSONL for identity checks;
    # only now retain test radio features for scoring.
    test_ids = set(reviewed.sealed["record_digests"])
    test_records = []
    with records.open("r", encoding="utf-8") as stream:
        for line in stream:
            row = json.loads(line)
            if row.get("record_digest") in test_ids:
                test_records.append(row)
    if len(test_records) != len(test_ids):
        raise ScientificGateError("Sealed test-record count mismatch")
    rows = extract_features(test_records, profile,
                            atomic_scan_verified=reviewed.approval["atomic_scan_verified"],
                            verified_frequency_band=reviewed.approval["verified_frequency_band"])
    eligible = [row for row in rows if row.eligibility == "ELIGIBLE"]
    if not eligible:
        raise ScientificGateError("No test observations eligible for the frozen model")
    matrix = np.asarray([[row.values[name] for name in feature_names] for row in eligible], dtype=float)
    if not np.isfinite(matrix).all():
        raise ScientificGateError("Non-finite test features")
    # joblib is pickle-based: only load a trusted, locally authored and hash-verified release.
    scaler = trusted_artifact(release_dir / "scaler.joblib", model_manifest["scaler_sha256"])
    model = trusted_artifact(release_dir / "model.joblib", model_manifest["model_sha256"])
    scores = score_frozen_rows(model, scaler, matrix)
    threshold = float(model_manifest["threshold"])
    if not math.isfinite(threshold):
        raise ScientificGateError("Invalid stored threshold")
    groups = independent_groups(test_records)
    metrics = normal_metrics(scores.tolist(), threshold, len(rows),
                             [groups[row.record_digest] for row in eligible])
    result = {
        "scope": "INDEPENDENT_VERIFIED_NORMAL_TEST_ONLY",
        "status": "EVALUATED_ONCE_WITH_AUTHORIZATION",
        "evaluated_at_utc": datetime.now(timezone.utc).isoformat(),
        "model_manifest_sha256": sha256(model_manifest_path),
        "approval_sha256": reviewed.approval_sha256,
        "authorization_sha256": sha256(authorization),
        "frozen_threshold": threshold,
        "no_model_or_threshold_refit": True,
        "metrics": metrics,
        "eligibility_policy": provenance["eligibility_policy"],
        "eligibility_counts": eligibility_counts(rows),
        "proposed_acceptance": proposed_normal_acceptance(metrics),
        "limitations": ["No confirmed attack samples: no attack detection precision, recall, F1 or AUC",
                        "Nominal Wilson interval may understate uncertainty with correlated Wi-Fi observations"],
    }
    staging = output_dir.with_name(output_dir.name + ".staging-" + uuid.uuid4().hex[:12])
    output_dir.parent.mkdir(parents=True, exist_ok=True)
    staging.mkdir(mode=0o700, parents=False, exist_ok=False)
    try:
        (staging / "normal_test_evaluation.json").write_text(
            json.dumps(result, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
        (staging / "normal_test_evaluation.json").chmod(0o600)
        staging.rename(output_dir)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return {"status": "IMPLEMENTADO_NAO_VALIDADO", "evaluation_file": str(output_dir / "normal_test_evaluation.json"),
            "normal_false_alerts": metrics["normal_false_alerts"], "eligible": metrics["eligible"]}
