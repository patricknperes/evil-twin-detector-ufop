#!/usr/bin/env python3
"""Export observed Wi-Fi data to a private pseudonymized research JSONL.

This is a READ-ONLY observation export, not a normality audit or training approval.
It never exports SSID/BSSID/interface IDs, location, user IDs or raw metadata.
Observed BSSIDs are used for grouping only; they are not trusted AP identities.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
import sys
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "research" / "datasets"))

from pipeline.records import DatasetSchemaError, convert_row

DATASET_ID = "etd_local_observations_unverified_v1"


@dataclass(frozen=True)
class ControlledSelection:
    """Exact operator-supplied experiment boundaries, never a legitimacy label."""

    ssid: str
    bssid: str
    interface_id: str
    source: str
    start_utc: datetime
    end_utc: datetime
    expected_scans: int


def parse_utc(value: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (TypeError, ValueError) as error:
        raise ExportBlocked("Invalid UTC timestamp; use 2026-11-23T20:37:00Z") from error
    if parsed.tzinfo is None or parsed.utcoffset() != timezone.utc.utcoffset(parsed):
        raise ExportBlocked("Experiment timestamps must include UTC timezone")
    return parsed.astimezone(timezone.utc)


def _controlled_scan_ids(conn: sqlite3.Connection, selection: ControlledSelection) -> list[str]:
    if not selection.ssid or not selection.ssid.strip() or len(selection.ssid) > 256:
        raise ExportBlocked("Invalid SSID filter")
    if not re.fullmatch(r"(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}", selection.bssid):
        raise ExportBlocked("BSSID filter must be six colon-separated hexadecimal octets")
    if not selection.interface_id or len(selection.interface_id) > 128:
        raise ExportBlocked("Invalid interface filter")
    if selection.source != "PERIODIC":
        raise ExportBlocked("Controlled research export requires PERIODIC scan source")
    if selection.end_utc <= selection.start_utc or (selection.end_utc - selection.start_utc).total_seconds() > 86400:
        raise ExportBlocked("Experiment time window must be ordered and <= 24 hours")
    if not 1 <= selection.expected_scans <= 500:
        raise ExportBlocked("Expected scan count must be between 1 and 500")

    scans = []
    for row in conn.execute("""
        SELECT scan_id, status, requested_at_utc
          FROM local_scan
         WHERE platform = 'WINDOWS' AND source = ? AND interface_id = ?
         ORDER BY requested_at_utc, scan_id
    """, (selection.source, selection.interface_id)):
        try:
            requested = parse_utc(row["requested_at_utc"])
        except ExportBlocked as error:
            raise ExportBlocked("Invalid source scan timestamp; export blocked") from error
        if selection.start_utc <= requested <= selection.end_utc:
            if row["status"] != "COMPLETED":
                raise ExportBlocked("A scan in the selected experiment did not complete")
            scans.append(row["scan_id"])
    if len(scans) != selection.expected_scans:
        raise ExportBlocked(f"Scan count mismatch: expected {selection.expected_scans}, found {len(scans)}")
    return scans


class ExportBlocked(ValueError):
    """Sensitive export failed closed."""


def _secret_from_environment() -> bytes:
    value = os.getenv("ETD_DATASET_PSEUDONYM_KEY", "")
    if len(value) != 64 or any(char not in "0123456789abcdefABCDEF" for char in value):
        raise ExportBlocked("ETD_DATASET_PSEUDONYM_KEY must contain 64 private hexadecimal characters")
    return bytes.fromhex(value)


def _read_only_connection(db_file: Path) -> sqlite3.Connection:
    if not db_file.is_file():
        raise ExportBlocked("The selected profile does not contain an existing SQLite database")
    conn = sqlite3.connect(db_file.resolve().as_uri() + "?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA query_only = ON")
    return conn


def export_profile(data_dir: Path, output: Path, environment_id: str, key: bytes,
                   selection: ControlledSelection | None = None) -> dict:
    if not environment_id or not environment_id.strip():
        raise ExportBlocked("--environment-id must identify the actual collection environment")
    if len(environment_id) > 128:
        raise ExportBlocked("--environment-id is too long")
    if len(key) != 32:
        raise ExportBlocked("A 32-byte pseudonymization secret is required")
    db_file = data_dir / "evil_twin_detector.sqlite3"
    output = output.resolve()
    report_path = output.with_suffix(output.suffix + ".quality.json")
    if output.exists() or report_path.exists() or output.with_suffix(output.suffix + ".writing").exists():
        raise ExportBlocked("Output exists: use a fresh private filename; never overwrite a scientific export")
    if output == db_file.resolve():
        raise ExportBlocked("Refusing to overwrite the source database")

    mapping = {
        "dataset_id": DATASET_ID, "time_zone": "UTC", "source_platform": "WINDOWS",
        "fields": {field: field for field in (
            "observed_at", "session_id", "environment_id", "source_ap_id", "ssid", "bssid",
            "rssi_dbm", "channel", "frequency_mhz", "security_protocol", "monitor_id",
        )},
    }
    counts = Counter()
    missing = Counter()
    export_sha256 = hashlib.sha256()
    temp_path = output.with_suffix(output.suffix + ".writing")
    output.parent.mkdir(parents=True, exist_ok=True)

    # Opening in URI mode=ro, with query_only, cannot create or alter a profile database.
    try:
        # Force LF on every OS. Otherwise Windows translates LF to CRLF, while
        # export_sha256 below hashes the original LF bytes, causing a mismatch.
        with _read_only_connection(db_file) as conn, temp_path.open("x", encoding="utf-8", newline="\n") as sink:
            if conn.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise ExportBlocked("Profile database integrity check did not pass")
            count_query = "SELECT COUNT(*) FROM wifi_observation"
            counts["source_observations"] = conn.execute(count_query).fetchone()[0]
            sql = """
                SELECT o.observation_id, o.scan_id, o.captured_at_utc, o.platform,
                       o.interface_id, o.ssid, o.bssid, o.signal_dbm, o.channel,
                       o.frequency_mhz, o.security_protocol, o.is_cached,
                       o.availability_flags, o.quality_flags,
                       s.status AS scan_status
                  FROM wifi_observation AS o
                  JOIN local_scan AS s ON s.scan_id = o.scan_id
            """
            params: tuple = ()
            selected_ids = []
            if selection is not None:
                selected_ids = _controlled_scan_ids(conn, selection)
                counts["selected_scans"] = len(selected_ids)
                placeholders = ", ".join("?" for _ in selected_ids)
                # Conditions are bound parameters. No matching on SSID alone:
                # other APs using the same name remain excluded.
                sql += f"""
                    WHERE o.scan_id IN ({placeholders}) AND o.interface_id = ?
                      AND o.ssid = ?
                      AND lower(replace(o.bssid, '-', ':')) = ?
                """
                params = (*selected_ids, selection.interface_id,
                          selection.ssid, selection.bssid.lower())
            sql += " ORDER BY o.captured_at_utc, o.observation_id"
            records = conn.execute(sql, params)
            matched_scans = set()
            for index, row in enumerate(records, start=1):
                if row["scan_status"] != "COMPLETED":
                    counts["skipped_noncompleted_scan"] += 1
                    continue
                if row["platform"] != "WINDOWS":
                    counts["skipped_other_platform"] += 1
                    continue
                if not row["bssid"]:
                    counts["skipped_missing_observed_bssid"] += 1
                    continue
                # Observed BSSID is ONLY a pseudonymous grouping key, never proof
                # that the access point belongs to a trusted administrator.
                raw = {
                    "observed_at": row["captured_at_utc"],
                    "session_id": row["scan_id"],
                    "environment_id": environment_id,
                    "source_ap_id": "observed_bssid:" + row["bssid"].lower(),
                    "monitor_id": row["interface_id"],
                    "ssid": row["ssid"], "bssid": row["bssid"],
                    "rssi_dbm": row["signal_dbm"],
                    "channel": row["channel"],
                    "frequency_mhz": row["frequency_mhz"],
                    "security_protocol": row["security_protocol"],
                }
                try:
                    canonical = convert_row(raw, index, mapping, key)
                except (DatasetSchemaError, ValueError):
                    counts["skipped_invalid_measurement"] += 1
                    continue
                payload = asdict(canonical)
                flags = json.loads(row["availability_flags"]) if isinstance(row["availability_flags"], str) else row["availability_flags"]
                source_quality = json.loads(row["quality_flags"]) if isinstance(row["quality_flags"], str) else row["quality_flags"]
                if not isinstance(flags, dict) or not isinstance(source_quality, list):
                    raise ExportBlocked("Invalid quality metadata in the local database")
                # Preserve limited quality findings; do not retain untrusted raw metadata.
                quality = set(payload["quality_flags"])
                quality.update(item for item in source_quality if isinstance(item, str) and re.fullmatch(r"[A-Z0-9_]{1,80}", item))
                if row["is_cached"] == 1 or flags.get("is_cached") == "FRESHNESS_NOT_VERIFIED_BY_PLATFORM":
                    quality.add("SCAN_FRESHNESS_NOT_VERIFIED")
                payload["quality_flags"] = sorted(quality)
                payload["normality_label"] = "unverified"
                payload["training_approved"] = False
                for field in payload["availability_flags"]:
                    missing[field] += 1
                line = json.dumps(payload, sort_keys=True, ensure_ascii=False, allow_nan=False) + "\n"
                sink.write(line)
                export_sha256.update(line.encode("utf-8"))
                counts["exported"] += 1
                if selection is not None:
                    matched_scans.add(row["scan_id"])
        if not counts["exported"]:
            raise ExportBlocked("No suitable observations available for this read-only exploratory export")
        if selection is not None:
            counts["scans_with_target_observations"] = len(matched_scans)
            counts["scans_without_target_observations"] = len(selected_ids) - len(matched_scans)
        temp_path.replace(output)
        report = {
            "schema": "etd-local-observation-export-1.0.0",
            "created_at_utc": datetime.now(timezone.utc).isoformat(),
            "dataset_id": DATASET_ID,
            "source_kind": "PRIVATE_WINDOWS_SQLITE_OBSERVATIONS",
            "export_sha256": export_sha256.hexdigest(),
            "counts": dict(counts),
            "selection_mode": "CONTROLLED_SINGLE_AP" if selection is not None else "ALL_PROFILE_OBSERVATIONS",
            "selection_boundaries": "OPERATOR_DECLARED_NOT_INDEPENDENTLY_VERIFIED" if selection is not None else "NOT_FILTERED",
            "missing_fields": dict(missing),
            "normality_evidence": "UNVERIFIED",
            "training_eligible_count": 0,
            "training_status": "BLOCKED",
            "environment_independence": "NOT_ESTABLISHED",
            "session_semantics": "One scan_id per scan; repeated scans of the same environment are not independent experiments",
            "source_ap_semantics": "Observed BSSID only; not independently authenticated AP ownership",
            "privacy": "HMAC-SHA256 pseudonyms; raw identifiers and key are never exported",
            "limitations": [
                "Raw Wi-Fi captures may be stale; RSSI/channel do not prove Evil Twin",
                "This export is exploratory, not an approval, training release, or attack ground truth",
            ],
        }
        report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", errors="strict")
        return report
    except Exception:
        temp_path.unlink(missing_ok=True)
        # Prevent a stranded prepared dataset without its quality and provenance report.
        if output.exists() and not report_path.exists():
            output.unlink()
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description="Read-only, pseudonymized export for research; no training approval")
    parser.add_argument("--data-dir", type=Path, required=True, help="Exact profile folder containing SQLite")
    parser.add_argument("--output", type=Path, required=True, help="Private JSONL; use research/datasets/processed")
    parser.add_argument("--environment-id", required=True, help="Operator label of physical environment, not a verified legitimacy label")
    parser.add_argument("--ssid", help="Exact SSID for controlled single-AP research export")
    parser.add_argument("--bssid", help="Exact observed BSSID, e.g. 02:00:00:00:00:15")
    parser.add_argument("--interface-id", help="Exact scanning adapter GUID")
    parser.add_argument("--source", choices=["PERIODIC"], help="Scan origin of controlled experiment")
    parser.add_argument("--scan-start-utc", help="Inclusive start of experiment, UTC")
    parser.add_argument("--scan-end-utc", help="Inclusive end of experiment, UTC")
    parser.add_argument("--expected-scans", type=int, help="Fail closed if interval does not contain this many scans")
    args = parser.parse_args()
    try:
        filters = [args.ssid, args.bssid, args.interface_id, args.source,
                   args.scan_start_utc, args.scan_end_utc, args.expected_scans]
        if any(item is not None for item in filters) and not all(item is not None for item in filters):
            raise ExportBlocked("Filtered experiment requires all seven selection options")
        selection = None
        if all(item is not None for item in filters):
            selection = ControlledSelection(
                ssid=args.ssid, bssid=args.bssid, interface_id=args.interface_id,
                source=args.source, start_utc=parse_utc(args.scan_start_utc),
                end_utc=parse_utc(args.scan_end_utc), expected_scans=args.expected_scans,
            )
        result = export_profile(args.data_dir, args.output, args.environment_id,
                                _secret_from_environment(), selection=selection)
    except (sqlite3.Error, OSError, ExportBlocked, DatasetSchemaError, ValueError) as exc:
        print(f"BLOQUEADO: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
