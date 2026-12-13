"""Export digest must describe on-disk bytes on all operating systems."""

import hashlib
import json
import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from export_local_observations import export_profile
from verify_local_export import VerificationError, verify_export

KEY = bytes(range(32))  # Test-only key; never a production secret.


def _profile(tmp_path: Path) -> Path:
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
        conn.execute("INSERT INTO local_scan VALUES (?, ?)", ("s1", "COMPLETED"))
        conn.execute("INSERT INTO wifi_observation VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
            "obs1", "s1", "2026-11-22T20:00:00Z", "WINDOWS", "private-interface",
            "TestNetwork", "00:11:22:33:44:55", -63, 11, 2462, "WPA2", 0,
            json.dumps({"is_cached": "FRESHNESS_NOT_VERIFIED_BY_PLATFORM"}), json.dumps([]),
        ))
    return profile


def test_export_digest_is_of_real_file_bytes(tmp_path):
    profile = _profile(tmp_path)
    dest = tmp_path / "observations.jsonl"
    report = export_profile(profile, dest, "environment-1", KEY)
    file_bytes = dest.read_bytes()
    assert b"\r\n" not in file_bytes
    assert file_bytes.endswith(b"\n")
    assert hashlib.sha256(file_bytes).hexdigest() == report["export_sha256"]
    assert verify_export(dest)["integrity"] == "OK"
    assert verify_export(dest)["training_status"] == "BLOCKED"


def test_legacy_crlf_is_diagnosed_without_approving_training(tmp_path):
    profile = _profile(tmp_path)
    dest = tmp_path / "observations.jsonl"
    report = export_profile(profile, dest, "environment-1", KEY)
    original = dest.read_bytes()
    dest.write_bytes(original.replace(b"\n", b"\r\n"))
    verification = verify_export(dest)
    assert verification["integrity"] == "LEGACY_WINDOWS_CRLF_MATCH"
    assert verification["reported_sha256"] == report["export_sha256"]
    assert verification["training_status"] == "BLOCKED"
    assert dest.read_bytes() != original  # Verification never modifies the export.


def test_digest_rejects_mutation_and_truncation(tmp_path):
    profile = _profile(tmp_path)
    dest = tmp_path / "observations.jsonl"
    export_profile(profile, dest, "environment-1", KEY)
    dest.write_bytes(dest.read_bytes().replace(b"WPA2", b"OPEN"))
    with pytest.raises(VerificationError, match="SHA-256 mismatch"):
        verify_export(dest)
    dest.write_bytes(b"")
    with pytest.raises(VerificationError, match="Empty"):
        verify_export(dest)
