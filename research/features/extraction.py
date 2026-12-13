"""Build per-observation numeric features from canonical Wi-Fi observations.

All contextual attributes derive only from an explicitly verified simultaneous scan
within the *same fold*. They never consult a model, test data, or other environments.
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

SCHEMA_PATH = Path(__file__).with_name("feature_schema.json")


def read_schema() -> dict[str, Any]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


@dataclass(frozen=True)
class FeatureRow:
    record_digest: str
    group_digest: str
    eligibility: str
    values: dict[str, float]
    missing_reasons: dict[str, str]


def _number(row: dict, field: str, minimum: float, maximum: float) -> tuple[float | None, str | None]:
    value = row.get(field)
    if value is None or isinstance(value, bool):
        return None, (row.get("availability_flags") or {}).get(field, "SOURCE_FIELD_MISSING")
    if not isinstance(value, (int, float)) or not math.isfinite(value) or not minimum <= value <= maximum:
        return None, "INVALID_PHYSICAL_MEASUREMENT"
    return float(value), None

def channel_from_frequency(
    frequency: float,
) -> int | None:
    """Map supported Wi-Fi center frequencies to channels."""

    if frequency == 2484:
        return 14

    if (
        2412 <= frequency <= 2472
        and (frequency - 2412) % 5 == 0
    ):
        return int((frequency - 2407) // 5)

    if (
        5005 <= frequency <= 5895
        and (frequency - 5000) % 5 == 0
    ):
        return int((frequency - 5000) // 5)

    if frequency == 5935:
        return 2

    if (
        5955 <= frequency <= 7115
        and (frequency - 5950) % 5 == 0
    ):
        return int((frequency - 5950) // 5)

    return None


def frequency_band(frequency: float) -> str:
    return "2.4" if frequency < 2500 else "5" if frequency < 5925 else "6"


def freshness_reason(row: dict) -> str | None:
    flags = row.get("quality_flags") or []
    if "SCAN_CACHED_OBSERVATION" in flags or row.get("is_cached") is True:
        return "CACHED_OBSERVATION"
    if ("SCAN_FRESHNESS_NOT_VERIFIED" in flags
            or ("is_cached" in row and row["is_cached"] is not False)
            or (row.get("availability_flags") or {}).get("is_cached")):
        return "FRESHNESS_NOT_VERIFIED"
    return None


def extract_features(
    records: list[dict],
    profile: str,
    *,
    atomic_scan_verified: bool = False,
    verified_frequency_band: str | None = None,
    schema: dict | None = None,
) -> list[FeatureRow]:
    """Strict scientific feature extraction."""

    return _extract_features(
        records,
        profile,
        atomic_scan_verified=atomic_scan_verified,
        legacy_exploration=False,
        verified_frequency_band=verified_frequency_band,
        schema=schema,
    )


def extract_legacy_exploratory_features(
    records: list[dict],
) -> list[FeatureRow]:
    """Restricted extraction for the historical non-release demo."""

    for row in records:
        if (
            row.get("dataset_id")
            != "etd_local_observations_unverified_v1"
            or row.get("normality_label") != "unverified"
            or row.get("training_approved") is not False
            or row.get("source_platform") != "WINDOWS"
            or "SCAN_FRESHNESS_NOT_VERIFIED"
            not in (row.get("quality_flags") or [])
        ):
            raise ValueError(
                "Invalid legacy exploratory scope"
            )

    return _extract_features(
        records,
        "radio_frequency_v1",
        atomic_scan_verified=False,
        legacy_exploration=True,
    )


def _extract_features(
    records: list[dict],
    profile: str,
    *,
    atomic_scan_verified: bool,
    legacy_exploration: bool,
    verified_frequency_band: str | None = None,
    schema: dict | None = None,
) -> list[FeatureRow]:
    schema = schema if schema is not None else read_schema()
    if profile not in schema["profiles"]:
        raise ValueError(f"Unknown feature profile: {profile}")
    spec = schema["profiles"][profile]
    if spec["requires_verified_atomic_scan"] and not atomic_scan_verified:
        raise ValueError("Contextual features require independently verified atomic-scan semantics")
    groups: dict[tuple[str, ...], list[dict]] = defaultdict(list)
    for row in records:
        key = tuple(str(row.get(x) or "") for x in
                    ("dataset_id", "environment_digest", "session_digest", "observed_at_utc"))
        groups[key].append(row)
    result: list[FeatureRow] = []
    for key, members in groups.items():
        by_ssid: dict[str, list[dict]] = defaultdict(list)
        for row in members:
            if row.get("ssid_digest"):
                by_ssid[row["ssid_digest"]].append(row)
        for row in members:
            vals: dict[str, float] = {}
            missing: dict[str, str] = {}
            for name, bounds in {"rssi_dbm": (-140, 0), "channel": (1, 233),
                                 "frequency_mhz": (2400, 7125)}.items():
                if name not in spec["features"]:
                    continue
                value, reason = _number(row, name, *bounds)
                if reason is not None:
                    missing[name] = reason
                else:
                    vals[name] = value  # type: ignore[assignment]
            channel = vals.get("channel")

            frequency, frequency_reason = _number(
                row, "frequency_mhz", 2400, 7125
            )

            if channel is not None:
                if not channel.is_integer():
                    missing["channel"] = (
                        "NON_INTEGER_CHANNEL"
                    )

                elif frequency is not None:
                    expected_channel = channel_from_frequency(
                        frequency
                    )

                    if expected_channel is None:
                        missing["frequency_mhz"] = (
                            "UNSUPPORTED_WIFI_FREQUENCY"
                        )

                    elif channel != expected_channel:
                        missing["channel"] = (
                            "CHANNEL_FREQUENCY_MISMATCH"
                        )

                elif row.get("frequency_mhz") is not None:
                    missing["frequency_mhz"] = (
                        frequency_reason
                        or "INVALID_PHYSICAL_MEASUREMENT"
                    )
            if spec["requires_verified_band"] and verified_frequency_band is not None:
                if frequency is None or channel_from_frequency(frequency) is None:
                    missing["frequency_mhz"] = "BAND_UNVERIFIED"
                elif frequency_band(frequency) != verified_frequency_band:
                    missing["frequency_mhz"] = "BAND_DIFFERS_FROM_APPROVED_PROFILE"
            if "same_ssid_ap_count" in spec["features"]:
                peers = by_ssid.get(row.get("ssid_digest") or "", [])
                if not peers or any(not p.get("bssid_digest") for p in peers):
                    missing["same_ssid_ap_count"] = "MISSING_SSID_OR_BSSID_IN_ATOMIC_SCAN"
                else:
                    vals["same_ssid_ap_count"] = float(len({p["bssid_digest"] for p in peers}))
            if "same_ssid_security_variants" in spec["features"]:
                peers = by_ssid.get(row.get("ssid_digest") or "", [])
                if not peers or any(not p.get("security_protocol") for p in peers):
                    missing["same_ssid_security_variants"] = "MISSING_SECURITY_IN_ATOMIC_SCAN"
                else:
                    vals["same_ssid_security_variants"] = float(len({
                        p["security_protocol"].strip().upper() for p in peers
                    }))
            quality_flags = row.get("quality_flags") or []

            if (
                not row.get("record_digest")
                or not row.get("environment_digest")
                or not row.get("session_digest")
            ):
                eligibility = "INCOMPATIBLE_SCHEMA"

            elif "COLLECTION_ERROR" in quality_flags:
                eligibility = "COLLECTION_ERROR"

            elif freshness_reason(row) == "CACHED_OBSERVATION":
                missing["freshness"] = (
                    "CACHED_OBSERVATION"
                )
                eligibility = "INSUFFICIENT_CONTEXT"

            elif (
                freshness_reason(row) == "FRESHNESS_NOT_VERIFIED"
                and not legacy_exploration
            ):
                missing["freshness"] = (
                    "FRESHNESS_NOT_VERIFIED"
                )
                eligibility = "INSUFFICIENT_CONTEXT"

            elif (
                "ZERO_RSSI_REVIEW" in quality_flags
                or vals.get("rssi_dbm") == 0.0
            ):
                missing["rssi_dbm"] = (
                    "ZERO_RSSI_REVIEW_REQUIRED"
                )
                eligibility = "INSUFFICIENT_CONTEXT"

            elif spec["requires_verified_atomic_scan"] and any(
                freshness_reason(peer) is not None for peer in members
            ):
                missing["atomic_scan"] = "ATOMIC_SCAN_HAS_UNVERIFIED_ENTRIES"
                eligibility = "INSUFFICIENT_CONTEXT"

            elif missing:
                eligibility = "MISSING_REQUIRED_FEATURE"

            else:
                eligibility = "ELIGIBLE"
            result.append(FeatureRow(
                record_digest=row.get("record_digest", ""),
                group_digest=row.get("session_digest", ""),
                eligibility=eligibility,
                values={name: vals[name] for name in spec["features"] if name in vals},
                missing_reasons=missing,
            ))
    return result


def validate_frozen_policy(manifest: dict, provenance: dict, schema: dict) -> list[str]:
    """Reject releases from other eligibility/selection protocols before scoring."""
    profile = provenance.get("feature_profile")
    variant = provenance.get("primary_variant")
    policy = schema["local_campaign_protocol"]
    spec = schema["profiles"].get(profile)
    if (spec is None or provenance.get("eligibility_policy") != schema["eligibility_policy"]
            or manifest.get("algorithm") != policy["primary_algorithm"]
            or provenance.get("primary_algorithm") != policy["primary_algorithm"]
            or manifest.get("feature_schema_version") != f'{schema["schema_version"]}/{profile}/{variant}'):
        raise ValueError("Incompatible frozen R05 feature policy")
    features = spec["features"]
    if variant == "full":
        expected = features
    elif isinstance(variant, str) and variant.startswith("without_") and variant[8:] in features:
        expected = [name for name in features if name != variant[8:]]
    else:
        raise ValueError("Invalid frozen primary variant")
    if len(expected) < 2 or provenance.get("selected_features") != expected:
        raise ValueError("Invalid frozen feature order")
    if spec["requires_verified_band"] and provenance.get("verified_frequency_band") not in ("2.4", "5", "6"):
        raise ValueError("Unverified frozen frequency band")
    if "etd_local_scientific_sessions_v1" in manifest.get("dataset_manifest_ids", []):
        if profile != policy["feature_profile"] or provenance.get("target_normal_false_alert_rate") != policy["target_normal_false_alert_rate"]:
            raise ValueError("Frozen local campaign does not match predeclared protocol")
    return list(expected)
