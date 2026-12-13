"""Regression tests for private, read-only Wi-Fi observation export."""

import json
import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from export_local_observations import ExportBlocked, export_profile

KEY = bytes(range(32))  # Test-only deterministic fixture; never real private data.


def make_profile(tmp_path: Path) -> Path:
    profile = tmp_path / "profile"
    profile.mkdir()
    with sqlite3.connect(profile / "evil_twin_detector.sqlite3") as conn:
        conn.executescript("""
            CREATE TABLE local_scan(scan_id TEXT PRIMARY KEY, status TEXT);
            CREATE TABLE wifi_observation(
                observation_id TEXT PRIMARY KEY, scan_id TEXT, captured_at_utc TEXT,
                platform TEXT, interface_id TEXT, ssid TEXT, bssid TEXT,
                signal_dbm REAL, channel INT, frequency_mhz INT, security_protocol TEXT,
                is_cached INT, availability_flags TEXT, quality_flags TEXT);
        """)
        conn.executemany("INSERT INTO local_scan VALUES (?,?)", [("s1", "COMPLETED"), ("s2", "COMPLETED")])
        for number in range(2):
            conn.execute("INSERT INTO wifi_observation VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
                f"obs{number}", f"s{number+1}", f"2026-11-22T20:00:0{number}Z",
                "WINDOWS", "private-interface-identifier", "ETD_TEST_NETWORK", "02:00:00:00:00:81",
                -60.0 - number, 161, 5805, "WPA2", None,
                json.dumps({"is_cached": "FRESHNESS_NOT_VERIFIED_BY_PLATFORM"}), json.dumps([]),
            ))
    return profile


def test_export_pseudonymizes_and_remains_unverified(tmp_path):
    profile = make_profile(tmp_path)
    target = tmp_path / "private.jsonl"
    summary = export_profile(profile, target, "synthetic-test-environment", KEY)
    assert summary["counts"]["exported"] == 2
    assert summary["training_status"] == "BLOCKED"
    raw = target.read_text()
    assert "ETD_TEST_NETWORK" not in raw
    assert "02:00:00" not in raw
    assert "private-interface-identifier" not in raw
    assert "synthetic-test-environment" not in raw
    records = [json.loads(line) for line in raw.splitlines()]
    assert records[0]["ap_digest"] == records[1]["ap_digest"]
    assert records[0]["session_digest"] != records[1]["session_digest"]
    assert all(row["normality_label"] == "unverified" and not row["training_approved"] for row in records)
    assert all("SCAN_FRESHNESS_NOT_VERIFIED" in row["quality_flags"] for row in records)
    # Source SQLite must remain byte-for-byte identical after the export.
    with sqlite3.connect(profile / "evil_twin_detector.sqlite3") as conn:
        assert conn.execute("SELECT COUNT(*) FROM wifi_observation").fetchone()[0] == 2
    with pytest.raises(ExportBlocked, match="Output exists"):
        export_profile(profile, target, "synthetic-test-environment", KEY)


def test_export_requires_existing_source_and_private_key(tmp_path):
    with pytest.raises(ExportBlocked, match="existing SQLite"):
        export_profile(tmp_path, tmp_path / "x.jsonl", "test", KEY)
    profile = make_profile(tmp_path)
    with pytest.raises(ExportBlocked, match="secret"):
        export_profile(profile, tmp_path / "x.jsonl", "test", b"short")
