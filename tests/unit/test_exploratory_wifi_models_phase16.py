"""Tests only synthetic fixture rows, NEVER claims about real Wi-Fi/AP attacks."""
import hashlib
import json
import sys
from pathlib import Path

import pytest

pytest.importorskip("sklearn")
pytest.importorskip("numpy")

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from explore_local_wifi_models import ExploratoryError, analyze


def fixture_exports(folder: Path) -> None:
    for name, center in (("A", -40), ("B", -49), ("C", -69)):
        file_name = {
            "A": "lab_celular_01_intel_periodic_01.jsonl",
            "B": "lab_celular_01_sessao_b.jsonl",
            "C": "lab_celular_01_sessao_c.jsonl",
        }[name]
        path = folder / file_name
        lines = []
        for i in range(10):
            row = {
                "record_digest": f"synthetic-{name}-{i}",
                "dataset_id": "etd_local_observations_unverified_v1",
                "environment_digest": f"synthetic-environment-{name}",
                "session_digest": f"synthetic-session-{name}-{i}",
                "ap_digest": f"synthetic-ap-{name}",
                "ssid_digest": f"synthetic-ssid-{name}",
                "bssid_digest": f"synthetic-bssid-{name}",
                "observed_at_utc": f"2026-11-23T21:{i:02}:00Z",
                "rssi_dbm": float(center - i % 4),
                "channel": 161,
                "frequency_mhz": 5805,
                "security_protocol": "WPA2/WPA3",
                "source_platform": "WINDOWS",
                "quality_flags": ["SCAN_FRESHNESS_NOT_VERIFIED"],
                "normality_label": "unverified",
                "training_approved": False,
            }
            lines.append(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")
        raw = "".join(lines).encode("utf-8")
        path.write_bytes(raw)
        quality = {
            "schema": "etd-local-observation-export-1.0.0",
            "export_sha256": hashlib.sha256(raw).hexdigest(),
            "counts": {"exported": 10},
            "normality_evidence": "UNVERIFIED",
            "training_status": "BLOCKED",
        }
        path.with_suffix(path.suffix + ".quality.json").write_text(json.dumps(quality), encoding="utf-8")


def test_exploration_scores_but_does_not_create_release(tmp_path):
    fixture_exports(tmp_path)
    result = analyze(tmp_path)
    from research.features.extraction import (
        extract_features,
    )

    path = (
        tmp_path
        / "lab_celular_01_intel_periodic_01.jsonl"
    )

    rows = [
        json.loads(line)
        for line in path.read_text(
            encoding="utf-8"
        ).splitlines()
    ]

    strict = extract_features(
        rows,
        "radio_frequency_v1",
    )

    assert all(
        row.eligibility == "INSUFFICIENT_CONTEXT"
        for row in strict
    )

    assert all(
        row.missing_reasons["freshness"]
        == "FRESHNESS_NOT_VERIFIED"
        for row in strict
    )

    assert result["freshness_policy"] == (
        "LEGACY_EXPLORATORY_UNVERIFIED_ONLY"
    )

    assert result["model_persisted"] is False
    assert result["training_rows"] == 20
    assert result["varying_features_in_training"] == ["rssi_dbm"]
    assert result["constant_features_in_training"] == ["channel", "frequency_mhz"]
    assert result["model_activated"] is False
    assert result["training_approved"] is False
    assert result["attack_ground_truth"] is False
    assert result["independent_validation"] is False
    assert set(result["model_comparison"]) == {"OneClassSVM", "IsolationForest"}
    assert len(list(tmp_path.iterdir())) == 6  # JSONL and quality metadata only.


def test_exploration_rejects_tampered_export(tmp_path):
    fixture_exports(tmp_path)
    path = tmp_path / "lab_celular_01_sessao_c.jsonl"
    path.write_bytes(path.read_bytes().replace(b"-69.0", b"-19.0"))
    with pytest.raises(ExploratoryError, match="verification failed"):
        analyze(tmp_path)


def test_exploration_rejects_approved_or_mislabeled_export(tmp_path):
    fixture_exports(tmp_path)
    path = tmp_path / "lab_celular_01_sessao_b.jsonl"
    quality = path.with_suffix(path.suffix + ".quality.json")
    report = json.loads(quality.read_text(encoding="utf-8"))
    report["training_status"] = "APPROVED"
    quality.write_text(json.dumps(report), encoding="utf-8")
    with pytest.raises(ExploratoryError, match="scientific-governance"):
        analyze(tmp_path)


@pytest.mark.parametrize(
    "scenario",
    [
        "cached",
        "zero_rssi",
        "channel_mismatch",
    ],
)
def test_exploration_rejects_other_quality_problems(
    tmp_path,
    scenario,
):
    fixture_exports(tmp_path)

    path = (
        tmp_path
        / "lab_celular_01_intel_periodic_01.jsonl"
    )

    rows = [
        json.loads(line)
        for line in path.read_text(
            encoding="utf-8"
        ).splitlines()
    ]

    if scenario == "cached":
        rows[0]["quality_flags"].append(
            "SCAN_CACHED_OBSERVATION"
        )

    elif scenario == "zero_rssi":
        rows[0]["rssi_dbm"] = 0.0

    elif scenario == "channel_mismatch":
        rows[0]["channel"] = 6

    raw = "".join(
        json.dumps(
            row,
            sort_keys=True,
            ensure_ascii=False,
        ) + "\n"
        for row in rows
    ).encode("utf-8")

    path.write_bytes(raw)

    quality_path = path.with_suffix(
        path.suffix + ".quality.json"
    )

    report = json.loads(
        quality_path.read_text(
            encoding="utf-8"
        )
    )

    report["export_sha256"] = (
        hashlib.sha256(raw).hexdigest()
    )

    quality_path.write_text(
        json.dumps(report),
        encoding="utf-8",
    )

    with pytest.raises(
        ExploratoryError,
        match="technically ineligible",
    ):
        analyze(tmp_path)
