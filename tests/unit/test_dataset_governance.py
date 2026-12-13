"""Prepared tests only: executed together with the integrated suite in Fase 15."""

import json
import sys
from dataclasses import asdict
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "research" / "datasets"))

from pipeline.quality import prepare
from pipeline.records import DatasetSchemaError, convert_row, load_mapping
from pipeline.splits import SplitBlocked, plan_split

KEY = bytes(range(32))  # TEST FIXTURE ONLY. Never used for production pseudonymization.


def write_mapping(path: Path):
    path.write_text(json.dumps({
        "dataset_id": "synthetic_test_fixture_only",
        "format": "csv", "time_zone": "UTC", "source_platform": "UNKNOWN",
        "normality_claim": "unverified",
        "fields": {"observed_at": "time", "session_id": "session", "environment_id": "environment",
                   "source_ap_id": "ap", "rssi_dbm": "dbm", "channel": "channel", "bssid": "bssid"},
    }), encoding="utf-8")


def test_missing_mapping_and_unsafe_normality_are_blocked(tmp_path):
    mapping = tmp_path / "map.json"
    write_mapping(mapping)
    data = json.loads(mapping.read_text())
    data["normality_claim"] = "normal_documented"
    mapping.write_text(json.dumps(data))
    with pytest.raises(DatasetSchemaError):
        load_mapping(mapping)


def test_no_real_bssid_is_invented(tmp_path):
    mapping = tmp_path / "map.json"
    write_mapping(mapping)
    fields = load_mapping(mapping)
    record = convert_row({"time": "2026-01-05T01:23:00Z", "session": "s1", "environment": "lab1",
                          "ap": "pseudonym-source-ap", "dbm": "-72", "channel": "6", "bssid": ""},
                         2, fields, KEY)
    assert record.bssid_digest is None
    assert record.availability_flags["bssid"] == "SOURCE_VALUE_MISSING"
    assert not record.training_approved
    assert "pseudonym-source-ap" not in record.to_json()


def test_prepare_rejects_unsafe_rows_without_disclosing_values(tmp_path):
    mapping = tmp_path / "map.json"
    write_mapping(mapping)
    original = tmp_path / "source.csv"
    original.write_text("time,session,environment,ap,dbm,channel,bssid\n"
                        "2026-01-05T01:23:00Z,s1,lab1,AP-one,-66,6,\n"
                        "2026-01-05T01:24:00Z,s1,lab1,AP-two,NaN,6,\n", encoding="utf-8")
    processed = tmp_path / "output.jsonl"
    report = prepare(original, mapping, processed, KEY)
    assert report["counts"]["valid"] == 1
    assert report["counts"]["rejected"] == 1
    assert report["training_eligible_count"] == 0
    assert "AP-one" not in processed.read_text()
    assert original.read_text().count("AP-one") == 1
    with pytest.raises(DatasetSchemaError):
        prepare(original, mapping, processed, KEY)


def test_strict_split_blocks_context_or_ap_leakage(tmp_path):
    source = tmp_path / "synthetic_only.jsonl"
    lines = []
    for n in range(12):
        lines.append(json.dumps({"record_digest": f"r{n}", "dataset_id": "synthetic",
                                 "environment_digest": "same-building", "session_digest": f"s{n}",
                                 "ap_digest": f"ap{n}"}))
    source.write_text("\n".join(lines) + "\n")
    with pytest.raises(SplitBlocked, match="isolated component"):
        plan_split(source)


def test_strict_split_can_make_four_disjoint_groups_without_approving_training(tmp_path):
    source = tmp_path / "synthetic_only.jsonl"
    lines = [json.dumps({"record_digest": f"r{n}", "dataset_id": "synthetic",
                         "environment_digest": f"independent-building-{n}",
                         "session_digest": f"session-{n}", "ap_digest": f"ap-{n}"}) for n in range(8)]
    source.write_text("\n".join(lines) + "\n")
    plan = plan_split(source)
    assert len(plan["assignment"]) == 4
    assert all(plan["counts"].values())
    assert plan["training_approval"].startswith("BLOCKED")
    assert len({item for values in plan["assignment"].values() for item in values}) == 8


def test_ssid_identity_is_preserved():
    mapping = {
        "dataset_id": "synthetic",
        "time_zone": "UTC",
        "source_platform": "WINDOWS",
        "fields": {
            "observed_at": "time",
            "session_id": "session",
            "environment_id": "environment",
            "source_ap_id": "ap",
            "rssi_dbm": "dbm",
            "ssid": "ssid",
            "bssid": "bssid",
        },
    }

    base = {
        "time": "2026-01-05T01:23:00Z",
        "session": "s1",
        "environment": "lab1",
        "ap": "fixture-ap",
        "dbm": -50,
        "bssid": "AA:BB:CC:DD:EE:FF",
    }

    ssids = [
        "MinhaRede",
        "minharede",
        "MinhaRede ",
        " MinhaRede",
        "null",
        "none",
    ]

    records = [
        convert_row(
            {**base, "ssid": ssid},
            index,
            mapping,
            KEY,
        )
        for index, ssid in enumerate(ssids, 1)
    ]

    digests = {
        record.ssid_digest
        for record in records
    }

    assert None not in digests
    assert len(digests) == len(ssids)

    for ssid in (None, ""):
        record = convert_row(
            {**base, "ssid": ssid},
            10,
            mapping,
            KEY,
        )

        assert record.ssid_digest is None


def test_mixed_bssid_separators_are_rejected(
    tmp_path
):
    mapping = tmp_path / "map.json"

    write_mapping(mapping)

    fields = load_mapping(mapping)

    row = {
        "time": "2026-01-05T01:23:00Z",
        "session": "s1",
        "environment": "lab1",
        "ap": "fixture-ap",
        "dbm": "-50",
        "channel": "6",
        "bssid": "AA:BB-CC:DD:EE:FF",
    }

    with pytest.raises(
        DatasetSchemaError,
        match="Invalid BSSID syntax",
    ):
        convert_row(
            row, 1, fields, KEY
        )
