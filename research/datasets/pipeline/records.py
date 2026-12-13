"""Explicit, fail-closed conversion of private flat Wi-Fi records to pseudonymous data.

Input is a separately acquired CSV/JSONL whose *exact* column names are mapped by
an operator. Produces no claim that a Wi-Fi network is legitimate or malicious.
"""

from __future__ import annotations

import csv
import hashlib
import hmac
import json
import re
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

_ALLOWED = {
    "observed_at", "session_id", "environment_id", "source_ap_id", "ssid", "bssid",
    "rssi_dbm", "channel", "frequency_mhz", "security_protocol", "monitor_id",
}
_REQUIRED = {"observed_at", "session_id", "environment_id", "source_ap_id"}
_MAC = re.compile(
    r"^(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$"
    r"|^(?:[0-9a-fA-F]{2}-){5}[0-9a-fA-F]{2}$"
)

class DatasetSchemaError(ValueError):
    """Dataset input is not acceptable for this mapping; never auto-correct silently."""


@dataclass(frozen=True)
class CanonicalRecord:
    record_digest: str
    dataset_id: str
    observed_at_utc: str
    environment_digest: str
    session_digest: str
    ap_digest: str
    monitor_digest: str | None
    ssid_digest: str | None
    bssid_digest: str | None
    rssi_dbm: float | None
    channel: int | None
    frequency_mhz: int | None
    security_protocol: str | None
    source_platform: str
    availability_flags: dict[str, str]
    quality_flags: list[str]
    normality_label: str = "unverified"
    training_approved: bool = False

    def to_json(self) -> str:
        return json.dumps(asdict(self), ensure_ascii=False, sort_keys=True, allow_nan=False)


def load_mapping(path: Path) -> dict[str, Any]:
    mapping = json.loads(path.read_text(encoding="utf-8"))
    if set(mapping) - {"dataset_id", "format", "fields", "time_zone", "source_platform", "normality_claim"}:
        raise DatasetSchemaError("Unknown mapping keys")
    fields = mapping.get("fields", {})
    if not isinstance(fields, dict) or not _REQUIRED <= fields.keys() or set(fields) - _ALLOWED:
        raise DatasetSchemaError("Explicit required field mapping missing or unsupported")
    if any(not isinstance(value, str) or not value.strip() for value in fields.values()):
        raise DatasetSchemaError("Field names must be nonempty strings")
    if len(set(fields.values())) != len(fields):
        raise DatasetSchemaError("Two canonical fields cannot silently share one source column")
    if mapping.get("format") not in ("csv", "jsonl"):
        raise DatasetSchemaError("Only CSV and JSONL accepted")
    if mapping.get("source_platform") not in ("WINDOWS", "LINUX", "ANDROID", "UNKNOWN"):
        raise DatasetSchemaError("Missing valid source platform")
    if mapping.get("normality_claim", "unverified") != "unverified":
        raise DatasetSchemaError("Normality cannot be approved by a field mapping")
    _parse_offset(mapping.get("time_zone"))
    if not isinstance(mapping.get("dataset_id"), str) or not mapping["dataset_id"].strip():
        raise DatasetSchemaError("dataset_id missing")
    return mapping


def _parse_offset(offset: str) -> timezone:
    if offset == "UTC":
        return timezone.utc
    if not isinstance(offset, str) or not re.fullmatch(r"[+-](?:0\d|1\d|2[0-3]):[0-5]\d", offset):
        raise DatasetSchemaError("Explicit time_zone must be UTC or fixed +HH:MM/-HH:MM")
    sign = 1 if offset.startswith("+") else -1
    hours, minutes = map(int, offset[1:].split(":"))
    return timezone(sign * timedelta(hours=hours, minutes=minutes))


def _parse_timestamp(value: Any, tz: timezone) -> str:
    raw = str(value).strip()
    if re.fullmatch(r"\d{17}", raw):
        dt = datetime.strptime(raw, "%Y%m%d%H%M%S%f")
    else:
        try:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError as exc:
            raise DatasetSchemaError("Invalid timestamp") from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=tz)
    return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def iter_input_rows(path: Path, mapping: dict[str, Any]) -> Iterator[tuple[int, dict[str, Any]]]:
    if mapping["format"] == "csv":
        with path.open("r", encoding="utf-8-sig", newline="") as stream:
            reader = csv.DictReader(stream, strict=True)
            if not reader.fieldnames or any(not name for name in reader.fieldnames):
                raise DatasetSchemaError("Invalid CSV header")
            missing = set(mapping["fields"].values()) - set(reader.fieldnames)
            if missing:
                raise DatasetSchemaError(f"Mapped columns missing: {sorted(missing)}")
            for line, row in enumerate(reader, 2):
                if None in row:
                    raise DatasetSchemaError(f"Row {line} has extra CSV columns")
                yield line, row
    else:
        with path.open("r", encoding="utf-8-sig") as stream:
            for line, text in enumerate(stream, 1):
                if len(text) > 1024 * 1024:
                    raise DatasetSchemaError(f"JSONL line {line} is larger than 1 MiB")
                if not text.strip():
                    continue
                value = json.loads(text)
                if not isinstance(value, dict):
                    raise DatasetSchemaError(f"JSONL line {line} must be an object")
                missing = set(mapping["fields"].values()) - value.keys()
                if missing:
                    raise DatasetSchemaError(f"JSONL line {line} lacks mapped keys")
                yield line, value


def _optional_text(value: Any) -> str | None:
    if value is None:
        return None
    result = str(value).strip()
    return result if result and result.lower() not in ("null", "none") else None

def _optional_ssid(value: Any) -> str | None:
    """Preserve the exact decoded SSID identity."""

    if value is None or value == "":
        return None

    if not isinstance(value, str):
        raise DatasetSchemaError("Invalid SSID type")

    return value

def _optional_numeric(value: Any, kind: type, key: str, minimum: float, maximum: float):
    value = _optional_text(value)
    if value is None:
        return None
    try:
        parsed = kind(value)
    except (ValueError, OverflowError) as exc:
        raise DatasetSchemaError(f"Invalid {key}") from exc
    if not minimum <= parsed <= maximum:
        raise DatasetSchemaError(f"{key} outside accepted physical range")
    return parsed


def _digest(secret: bytes, domain: str, value: str) -> str:
    return hmac.new(secret, (domain + "\x00" + value).encode("utf-8"), hashlib.sha256).hexdigest()


def convert_row(row: dict[str, Any], line: int, mapping: dict[str, Any], secret: bytes) -> CanonicalRecord:
    if len(secret) < 32:
        raise DatasetSchemaError("Pseudonym key requires at least 32 random bytes")
    fields: dict[str, str] = mapping["fields"]

    def get(name: str) -> Any:
        return row.get(fields[name]) if name in fields else None

    essentials = {key: _optional_text(get(key)) for key in _REQUIRED if key != "observed_at"}
    if not all(essentials.values()):
        raise DatasetSchemaError("Missing session/environment/AP provenance")
    tz = _parse_offset(mapping["time_zone"])
    timestamp = _parse_timestamp(get("observed_at"), tz)
    rssi = _optional_numeric(get("rssi_dbm"), float, "rssi_dbm", -140, 0)
    channel = _optional_numeric(get("channel"), int, "channel", 1, 233)
    frequency = _optional_numeric(get("frequency_mhz"), int, "frequency_mhz", 2400, 7125)
    if rssi is None and channel is None and frequency is None:
        raise DatasetSchemaError("No radio measurement; incompatible schema")
    bssid = _optional_text(get("bssid"))
    if bssid and not _MAC.fullmatch(bssid):
        raise DatasetSchemaError("Invalid BSSID syntax")
    ssid = _optional_ssid(get("ssid"))
    source = mapping["dataset_id"]
    flags = {name: ("SOURCE_FIELD_NOT_MAPPED" if name not in fields else "SOURCE_VALUE_MISSING")
             for name, item in (("ssid", ssid), ("bssid", bssid), ("rssi_dbm", rssi),
                                ("channel", channel), ("frequency_mhz", frequency),
                                ("security_protocol", _optional_text(get("security_protocol"))))
             if item is None}
    quality = []
    if rssi == 0:
        quality.append("ZERO_RSSI_REVIEW")
    if not bssid:
        quality.append("NO_REAL_BSSID")
    if not _optional_text(get("security_protocol")):
        quality.append("NO_SECURITY_PROTOCOL")
    # All identity-bearing strings, including source session and AP IDs, are HMACed.
    env = _digest(secret, "environment", source + "/" + essentials["environment_id"])
    session = _digest(secret, "session", source + "/" + essentials["environment_id"] + "/" + essentials["session_id"])
    ap = _digest(secret, "ap", source + "/" + essentials["source_ap_id"])
    monitor = _optional_text(get("monitor_id"))
    return CanonicalRecord(
        record_digest=_digest(secret, "record", f"{source}/{line}/{timestamp}/{essentials['source_ap_id']}"),
        dataset_id=source, observed_at_utc=timestamp,
        environment_digest=env, session_digest=session, ap_digest=ap,
        monitor_digest=_digest(secret, "monitor", source + "/" + monitor) if monitor else None,
        ssid_digest=_digest(secret, "ssid", source + "/" + ssid) if ssid else None,
        bssid_digest=_digest(secret, "bssid", source + "/" + bssid.lower().replace("-", ":")) if bssid else None,
        rssi_dbm=rssi, channel=channel, frequency_mhz=frequency,
        security_protocol=_optional_text(get("security_protocol")),
        source_platform=mapping["source_platform"], availability_flags=flags,
        quality_flags=quality,
    )
