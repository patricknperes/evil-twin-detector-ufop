"""Compare normal-only One-Class SVM and Isolation Forest; never examine test scores.

This module requires independently approved and genuinely acquired observations.
"""
from __future__ import annotations

import json
import math
import os
import platform
import shutil
import sys
import uuid
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import scipy
import sklearn
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler
from sklearn.svm import OneClassSVM

from research.evaluation.diagnostics import feature_report
from research.evaluation.metrics import normal_metrics
from research.evaluation.grouping import independent_groups
from research.features.extraction import FeatureRow, extract_features, read_schema
from research.features.scoring import score_frozen_rows
from research.training.gates import ScientificGateError, load_reviewed_development, sha256
from research.training.holdout import guarded

DEFAULT_SEED = 42


def _eligible(rows: list[FeatureRow], features: list[str]) -> tuple[np.ndarray, list[str]]:
    selected = [row for row in rows if row.eligibility == "ELIGIBLE"]
    matrix = np.asarray([[row.values[name] for name in features] for row in selected], dtype=np.float64)
    if matrix.size == 0:
        matrix = np.empty((0, len(features)), dtype=np.float64)
    if not np.isfinite(matrix).all():
        raise ScientificGateError("Non-finite features in eligible records")
    return matrix, [row.group_digest for row in selected]


def _atomic_json(path: Path, value: dict | list) -> None:
    if path.exists():
        raise ScientificGateError(f"Refusing to replace artifact {path.name}")
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False, sort_keys=True,
                               allow_nan=False) + "\n", encoding="utf-8")


def _score(estimator: OneClassSVM | IsolationForest, matrix: np.ndarray) -> np.ndarray:
    return -np.asarray(estimator.decision_function(matrix), dtype=np.float64).reshape(-1)


def _model(algorithm: str):
    if algorithm == "OneClassSVM":
        return OneClassSVM(kernel="rbf", gamma="scale", nu=0.05)
    if algorithm == "IsolationForest":
        return IsolationForest(n_estimators=200, max_samples="auto", contamination="auto",
                               random_state=DEFAULT_SEED, n_jobs=1)
    raise ScientificGateError("Unrecognized experiment algorithm")


def _hypothetical_sensitivity(model, scaler, subset: np.ndarray, feature_names: list[str]) -> dict:
    """One-variable perturbations; never treated as attacks or ground-truth labels."""
    if not len(subset):
        return {}
    original = _score(model, scaler.transform(subset))
    scenarios = {}
    bounds = {"rssi_dbm": (-140, 0, 10), "channel": (1, 233, 1),
              "frequency_mhz": (2400, 7125, 20),
              "same_ssid_ap_count": (1, 50, 1),
              "same_ssid_security_variants": (1, 10, 1)}
    for index, name in enumerate(feature_names):
        minimum, maximum, delta = bounds[name]
        altered = subset.copy()
        altered[:, index] = np.clip(altered[:, index] + delta, minimum, maximum)
        changed = _score(model, scaler.transform(altered)) - original
        scenarios[name + "_increase"] = {
            "hypothetical_only": True, "delta": delta,
            "off_manifold_possible": name in ("channel", "frequency_mhz"),
            "mean_score_change": float(np.mean(changed)),
            "fraction_increased_anomaly_score": float(np.mean(changed > 0)),
            "sample_count": len(subset),
        }
    return scenarios


@guarded("train")
def train_release(*, records: Path, quality: Path, manifest: Path, approval: Path,
                  split_dir: Path, output_dir: Path, profile: str,
                  target_normal_false_alert: float = 0.05) -> dict:
    if not 0.001 <= target_normal_false_alert <= 0.25:
        raise ScientificGateError("Target normal false-alert rate must be 0.001..0.25")
    if output_dir.exists():
        raise ScientificGateError("Immutable scientific release directory already exists")
    verified = load_reviewed_development(records, quality, manifest, approval, split_dir, profile)
    schema = read_schema()
    protocol = schema["local_campaign_protocol"]
    if (verified.approval["dataset_id"] == "etd_local_scientific_sessions_v1"
            and target_normal_false_alert != protocol["target_normal_false_alert_rate"]):
        raise ScientificGateError("Local campaign requires the predeclared P95 calibration")
    features = list(schema["profiles"][profile]["features"])
    rows = {fold: extract_features(verified.fold_records[fold], profile,
                                  atomic_scan_verified=verified.approval["atomic_scan_verified"],
                                  verified_frequency_band=verified.approval["verified_frequency_band"])
            for fold in ("reference", "train", "validation")}
    reference_matrix, _ = _eligible(rows["reference"], features)
    train_matrix, _ = _eligible(rows["train"], features)
    validation_matrix, _ = _eligible(rows["validation"], features)
    groups = independent_groups(verified.fold_records["validation"])
    validation_groups = [groups[r.record_digest] for r in rows["validation"] if r.eligibility == "ELIGIBLE"]
    if len(reference_matrix) < 5 or len(train_matrix) < 30 or len(validation_matrix) < 20:
        raise ScientificGateError("Need >=5 eligible reference, >=30 train, >=20 validation observations")
    if len(train_matrix) > 25_000:
        raise ScientificGateError("Training cap 25,000 rows for deterministic exact One-Class SVM; no silent subsampling")
    if len(set(validation_groups)) < 1:
        raise ScientificGateError("No independent validation groups")
    stats = feature_report(rows["train"], features)
    constant = {name for name in features
                if (stats["features"][name]["variance"] is None or
                    stats["features"][name]["variance"] <= 1e-12)}
    if len(features) - len(constant) < 2:
        raise ScientificGateError("Fewer than two nonconstant features in training; model non-informative")
    # The primary algorithm and variant are fixed by the protocol, not validation scores.
    primary_variant = "full" if not constant else "without_" + sorted(constant)[0]
    if len(constant) > 1:
        raise ScientificGateError("Primary protocol permits at most one constant feature")
    # Candidate sets (and all screening) are declared using only train-fold variability.
    variants = [("full", features)]
    for feature in features:
        if len(features) >= 3:
            variants.append(("without_" + feature, [x for x in features if x != feature]))
    results: list[dict] = []
    fitted_models: dict[str, tuple[object, StandardScaler, list[str]]] = {}
    for variant, names in variants:
        if any(name in constant for name in names):
            results.append({"variant": variant, "features": names, "status": "INCOMPLETO",
                            "reason": "Training feature has near-zero variance"})
            continue
        idx = [features.index(name) for name in names]
        train_sub = train_matrix[:, idx]
        val_sub = validation_matrix[:, idx]
        for algorithm in ("OneClassSVM", "IsolationForest"):
            scaler = StandardScaler().fit(train_sub)  # train ONLY
            x_train = scaler.transform(train_sub)
            x_val = scaler.transform(val_sub)
            model = _model(algorithm).fit(x_train)  # train ONLY
            scores_train = _score(model, x_train)
            scores_val = (score_frozen_rows(model, scaler, val_sub)
                          if algorithm == protocol["primary_algorithm"] else _score(model, x_val))
            if not np.isfinite(scores_val).all() or not np.isfinite(scores_train).all():
                raise ScientificGateError("Model produced invalid score")
            # 'higher' quantile yields deterministic tie policy; strict > threshold.
            quantile = 1.0 - target_normal_false_alert
            threshold = float(np.quantile(scores_val, quantile, method="higher"))
            metrics = normal_metrics(scores_val.tolist(), threshold,
                                     len(rows["validation"]), validation_groups)
            train_sd = float(np.std(scores_train))
            shift = abs(float(np.mean(scores_val)) - float(np.mean(scores_train))) / max(train_sd, 1e-12)
            name = variant + "__" + algorithm
            results.append({
                "candidate": name, "algorithm": algorithm, "variant": variant,
                "features": names, "status": "IMPLEMENTADO_NAO_VALIDADO", "evaluation_scope": "VALIDATION_NORMAL_ONLY",
                "validation": metrics, "train_score_std": train_sd,
                "normal_score_distribution_shift": shift,
                "threshold": threshold, "quantile": quantile,
                "quantile_method": "numpy.quantile(method='higher')",
                "sensitivity": _hypothetical_sensitivity(model, scaler, val_sub[:min(1000, len(val_sub))], names),
            })
            fitted_models[name] = (model, scaler, names)
    valid = [item for item in results if item.get("status") == "IMPLEMENTADO_NAO_VALIDADO"
             and item.get("train_score_std", 0) > 1e-12]
    if not valid:
        raise ScientificGateError("No model candidate with informative training scores")
    selected = next((r for r in valid if r["variant"] == primary_variant
                     and r["algorithm"] == protocol["primary_algorithm"]), None)
    if selected is None:
        raise ScientificGateError("Predeclared primary One-Class SVM is non-informative; no comparator fallback")
    chosen, scaler, chosen_features = fitted_models[selected["candidate"]]
    # Do not open, fit, or evaluate the sealed independent test during model selection.
    if output_dir.parent.resolve() == records.parent.resolve():
        raise ScientificGateError("Release must not be saved in the prepared dataset directory")
    staging = output_dir.with_name(output_dir.name + ".staging-" + uuid.uuid4().hex[:12])
    if staging.exists():
        raise ScientificGateError("Temporary release already exists")
    output_dir.parent.mkdir(parents=True, exist_ok=True)
    staging.mkdir(mode=0o700, parents=False, exist_ok=False)
    try:
        model_file, scaler_file = staging / "model.joblib", staging / "scaler.joblib"
        joblib.dump(chosen, model_file)
        joblib.dump(scaler, scaler_file)
        now = datetime.now(timezone.utc).isoformat()
        model_id = "etd2-" + selected["algorithm"].lower() + "-" + profile
        model_version = now.replace(":", "-")
        contract_manifest = {
            "model_id": model_id, "model_version": model_version,
            "algorithm": selected["algorithm"],
            "feature_schema_version": schema["schema_version"] + "/" + profile + "/" + selected["variant"],
            "dataset_manifest_ids": [verified.source_manifest["dataset_id"]],
            "split_plan_sha256": verified.split_sha256,
            "model_sha256": sha256(model_file), "scaler_sha256": sha256(scaler_file),
            "threshold": selected["threshold"], "greater_score_means_more_anomalous": True,
            "created_at_utc": now,
            "runtime_compatibility": {
                "WINDOWS": "INFERENCE_NOT_VALIDATED",
                "LINUX": "INFERENCE_NOT_VALIDATED",
                "ANDROID": "INFERENCE_NOT_VALIDATED; no ONNX export or numerical parity verified",
            },
        }
        _atomic_json(staging / "model_manifest.json", contract_manifest)
        shutil.copyfile(Path(__file__).resolve().parents[1] / "features/feature_schema.json", staging / "feature_schema.json")  # preserve exact schema bytes for parity and sealed evaluation
        _atomic_json(staging / "reference_snapshot.json", {
            "reference_fold_sha256": verified.development["fold_sha256"]["reference"],
            "eligible_reference_observations": len(reference_matrix),
            "reference_origin": "INDEPENDENT_VERIFIED_NORMAL_FOLD",
            "note": "Research reference provenance only; does not substitute a local trusted AP reference",
        })
        _atomic_json(staging / "validation_results.json", {
            "scope": "VERIFIED_NORMAL_ONLY; no real attacks were evaluated",
            "selection_rule": "Predeclared OneClassSVM; full or omit one train-constant feature; comparator and ablations development only",
            "primary_algorithm": protocol["primary_algorithm"], "primary_variant": primary_variant,
            "comparator_scope": "VALIDATION_NORMAL_ONLY; NOT A HELDOUT COMPARISON",
            "acceptance_targets": protocol["proposed_acceptance_targets"],
            "acceptance_status": protocol["acceptance_status"],
            "selected": selected["candidate"], "candidates": results,
            "target_normal_false_alert_rate": target_normal_false_alert,
            "test_normal_accessed": False,
        })
        _atomic_json(staging / "train_feature_diagnostics.json", stats)
        _atomic_json(staging / "scientific_provenance.json", {
            "research_phase": "F08-R05", "approval_sha256": verified.approval_sha256,
            "quality_sha256": sha256(quality), "source_manifest_sha256": sha256(manifest),
            "records_sha256": verified.records_sha256,
            "development_split_sha256": verified.split_sha256,
            "sealed_test_assignment_sha256": verified.sealed_sha256,
            "feature_schema_sha256": sha256(staging / "feature_schema.json"),
            "source_original_sha256": verified.source_manifest["checksum_sha256"],
            "splits": verified.development["counts"],
            "feature_profile": profile, "selected_features": chosen_features,
            "eligibility_policy": schema["eligibility_policy"],
            "verified_frequency_band": verified.approval["verified_frequency_band"],
            "primary_algorithm": protocol["primary_algorithm"],
            "primary_variant": primary_variant,
            "target_normal_false_alert_rate": target_normal_false_alert,
            "train_eligible": len(train_matrix), "validation_eligible": len(validation_matrix),
            "reference_eligible": len(reference_matrix),
            "threshold_rule": "Anomalous if score > threshold (equal is normal)",
            "threshold_method": "validation normal quantile: method=higher",
            "scaler_fit_scope": "train only", "model_fit_scope": "train only",
            "model_selection_scope": "predeclared algorithm and train-only variance; validation for calibration only", "sealed_test_status": "NOT_OPENED",
            "holdout_protocol": "LOGICAL_LOCAL_DATASET_RECEIPTS_R04",
            "packages": {"python": sys.version.split()[0], "numpy": np.__version__,
                         "scikit-learn": sklearn.__version__, "scipy": scipy.__version__,
                         "joblib": joblib.__version__},
            "seed": DEFAULT_SEED,
            "parity_status": "NOT_VALIDATED; Android model portability under review",
            "limitations": ["No real attack ground truth; no attack precision/recall/F1/AUC",
                            "No Android export or score parity established",
                            "Normality depends on independent external reviewer attestation",
                            "Comparator normal-only metrics cannot prove Evil Twin detection"],
        })
        vectors = validation_matrix[:min(12, len(validation_matrix)), [features.index(n) for n in chosen_features]]
        scores = score_frozen_rows(chosen, scaler, vectors)
        _atomic_json(staging / "parity_vectors_UNVALIDATED.json", {
            "status": "PENDING_ANDROID_PORT", "input_feature_order": chosen_features,
            "threshold": selected["threshold"], "score_rule": "-estimator.decision_function",
            "numerical_tolerance_proposal": {"absolute": 1e-5, "relative": 1e-4},
            "vectors": [{"features": [float(x) for x in vector], "desktop_score": float(score)}
                        for vector, score in zip(vectors, scores)],
        })
        for private_file in staging.iterdir():
            private_file.chmod(0o600)
        if output_dir.exists():
            raise ScientificGateError("A release appeared during preparation; refusing overwrite")
        staging.rename(output_dir)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return {
        "status": "IMPLEMENTADO_NAO_VALIDADO",
        "scientific_model_fitted": True,
        "release_path": str(output_dir), "selected_candidate": selected["candidate"],
        "selected_threshold": selected["threshold"],
        "limitation": "No verified attack-detection metrics and no Android parity; sealed test not evaluated",
    }
