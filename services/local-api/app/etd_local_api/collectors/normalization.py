"""Canonical observations without inventing missing platform measurements."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from uuid import UUID, uuid4

from evil_twin_contracts.models import Platform, WifiObservation

from .base import CollectedScan, RawAccessPoint

MAC_RE = re.compile(r"^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$")
NULLABLE_FIELDS = (
    "ssid", "bssid", "signal_dbm", "channel", "frequency_mhz",
    "security_protocol", "authentication_type", "cipher", "is_connected", "is_cached",
)


def normalize_bssid(
    value: str | None,
) -> tuple[str | None, str | None]:

    if value is None:
        return None, "NOT_PROVIDED"

    if not isinstance(value, str):
        return None, "INVALID_BSSID"

    canonical = value.strip().lower()

    if ":" in canonical and "-" in canonical:
        return None, "INVALID_BSSID"

    canonical = canonical.replace("-", ":")

    if MAC_RE.fullmatch(canonical):
        return canonical, None

    return None, "INVALID_BSSID"


def channel_from_frequency(freq_mhz: int | None) -> int | None:
    if freq_mhz is None:
        return None
    if freq_mhz == 2484:
        return 14
    if 2412 <= freq_mhz <= 2472 and (freq_mhz - 2412) % 5 == 0:
        return (freq_mhz - 2407) // 5
    if 5005 <= freq_mhz <= 5895 and (freq_mhz - 5000) % 5 == 0:
        return (freq_mhz - 5000) // 5
    if freq_mhz == 5935:
        return 2
    if 5955 <= freq_mhz <= 7115 and (freq_mhz - 5950) % 5 == 0:
        return (freq_mhz - 5950) // 5
    return None


def normalize_record(
    record: RawAccessPoint, scan_id: UUID, platform: Platform,
    interface_id: str, cached: bool | None, collector_version: str,
    captured_at: datetime | None = None,
) -> WifiObservation:
    """Null remains null with a specific absence reason, never a guessed radio value."""
    now = captured_at or datetime.now(timezone.utc)
    bssid, bssid_reason = normalize_bssid(record.bssid)
    flags = dict(record.availability_flags)
    quality = list(record.quality_flags)
    if cached is None:
        flags["is_cached"] = "FRESHNESS_NOT_VERIFIED_BY_PLATFORM"
    if bssid_reason:
        flags["bssid"] = flags.get("bssid", bssid_reason)
        if bssid_reason == "INVALID_BSSID":
            quality.append("INVALID_SOURCE_BSSID")
    values = dict(
        ssid=record.ssid,
        bssid=bssid,
        signal_dbm=record.signal_dbm,
        channel=record.channel,
        frequency_mhz=record.frequency_mhz,
        security_protocol=record.security_protocol,
        authentication_type=record.authentication_type,
        cipher=record.cipher,
        is_connected=record.is_connected,
        is_cached=cached,
    )
    # Some drivers return 0 MHz / invalid channels. No silent zero measurements.
    if values["frequency_mhz"] is not None and values["frequency_mhz"] <= 0:
        values["frequency_mhz"] = None
        flags["frequency_mhz"] = "INVALID_SOURCE_FREQUENCY"
        quality.append("INVALID_SOURCE_FREQUENCY")
    if values["channel"] is not None and values["channel"] <= 0:
        values["channel"] = None
        flags["channel"] = "INVALID_SOURCE_CHANNEL"
        quality.append("INVALID_SOURCE_CHANNEL")
    if values["channel"] is None and values["frequency_mhz"] is not None:
        values["channel"] = channel_from_frequency(values["frequency_mhz"])
    for key in NULLABLE_FIELDS:
        if values[key] is None and not flags.get(key):
            flags[key] = "NOT_AVAILABLE_FROM_COLLECTOR"
        if values[key] is not None:
            flags.pop(key, None)
    return WifiObservation(
        observation_id=uuid4(), scan_id=scan_id, captured_at_utc=now,
        platform=platform, collector_version=collector_version,
        interface_id=interface_id, raw_metadata=record.raw_metadata,
        availability_flags=flags, quality_flags=list(dict.fromkeys(quality)),
        **values,
    )



def normalize_scan(
    result: CollectedScan,
    scan_id: UUID,
    platform: Platform,
    collector_version: str,
) -> list[WifiObservation]:
    """Deduplicate within one scan, preferring verified freshness."""

    now = datetime.now(timezone.utc)

    selected: dict[
        tuple[str | None, str, int],
        int,
    ] = {}

    observations: list[WifiObservation] = []

    def freshness_priority(
        cached: bool | None,
    ) -> int:
        if cached is False:
            return 2

        if cached is None:
            return 1

        return 0

    for ap in result.records:
        cached = (
            ap.is_cached
            if ap.is_cached is not None
            else result.is_cached
        )

        observation = normalize_record(
            ap,
            scan_id,
            platform,
            result.interface_id,
            cached,
            collector_version,
            now,
        )

        if (
            observation.bssid is None
            or observation.frequency_mhz is None
            or "SSID_UTF8_REPLACEMENT"
            in observation.quality_flags
        ):
            observations.append(observation)
            continue

        dedup_key = (
            observation.ssid,
            observation.bssid,
            observation.frequency_mhz,
        )

        if dedup_key not in selected:
            selected[dedup_key] = len(observations)
            observations.append(observation)
            continue

        index = selected[dedup_key]
        previous = observations[index]

        if freshness_priority(
            observation.is_cached
        ) > freshness_priority(
            previous.is_cached
        ):
            observations[index] = observation

    return observations
