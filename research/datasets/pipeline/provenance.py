"""Shared validation of scientific collector provenance."""

from __future__ import annotations
from datetime import datetime, timedelta

import re


def validate_collector_provenance(
    report: dict,
    expected_count: int,
) -> dict[str, int] | None:
    """Validate recorded versions without inventing legacy provenance."""

    if 'collector_versions' not in report:
        return None

    versions = report['collector_versions']

    if (
        not isinstance(versions, dict)
        or not versions
        or any(
            not isinstance(version, str)
            or not re.fullmatch(
                r"[A-Za-z0-9][A-Za-z0-9._+-]{0,99}",
                version,
            )
            or type(count) is not int
            or count <= 0
            for version, count in versions.items()
        )
        or sum(versions.values()) != expected_count
    ):
        raise ValueError("Invalid collector provenance")

    return dict(sorted(versions.items()))

def validate_source_entry(entry: dict) -> None:
    """Validate acquisition-time checkout metadata."""

    required = {
        'schema_version',
        'git_commit',
        'working_tree_state',
        'captured_at_utc',
        'capture_scope',
    }

    if (
        not isinstance(entry, dict)
        or set(entry) != required
        or type(entry['schema_version']) is not int
        or entry['schema_version'] != 1
        or entry['capture_scope'] != 'SCANNER_INITIALIZATION'
    ):
        raise ValueError("Invalid source provenance")

    commit = entry['git_commit']
    state = entry['working_tree_state']

    if state not in ('CLEAN', 'DIRTY', 'UNKNOWN'):
        raise ValueError("Invalid source provenance")

    if state == 'UNKNOWN':
        if commit is not None:
            raise ValueError("Invalid source provenance")
    elif (
        not isinstance(commit, str)
        or not re.fullmatch(r'[0-9a-f]{40}', commit)
    ):
        raise ValueError("Invalid source provenance")

    stamp = entry['captured_at_utc']

    if not isinstance(stamp, str) or len(stamp) > 64:
        raise ValueError("Invalid source provenance")

    try:
        parsed = datetime.fromisoformat(
            stamp.replace('Z', '+00:00')
        )
    except ValueError as exc:
        raise ValueError(
            "Invalid source provenance"
        ) from exc

    if parsed.utcoffset() != timedelta(0):
        raise ValueError("Invalid source provenance")


def validate_source_provenance(
    report: dict,
    expected_count: int,
) -> dict | None:
    """Validate source provenance and observation accounting."""

    if 'source_provenance' not in report:
        return None

    provenance = report['source_provenance']

    if (
        not isinstance(provenance, dict)
        or set(provenance) != {
            'unrecorded_count', 'entries'
        }
    ):
        raise ValueError("Invalid source provenance")

    missing = provenance['unrecorded_count']
    entries = provenance['entries']

    if (
        type(missing) is not int
        or missing < 0
        or not isinstance(entries, list)
    ):
        raise ValueError("Invalid source provenance")

    total = missing
    seen = set()

    for entry in entries:
        if (
            not isinstance(entry, dict)
            or set(entry) != {'metadata', 'count'}
            or type(entry['count']) is not int
            or entry['count'] <= 0
        ):
            raise ValueError("Invalid source provenance")

        metadata = entry['metadata']

        validate_source_entry(metadata)

        identity = tuple(
            sorted(metadata.items())
        )

        if identity in seen:
            raise ValueError("Invalid source provenance")

        seen.add(identity)
        total += entry['count']

    if total != expected_count:
        raise ValueError("Invalid source provenance")

    return provenance

def build_acquisition_evidence(
    raw_metadata: dict,
) -> dict:
    """Export only explicitly allowed acquisition metadata."""

    config = raw_metadata.get(
        'etd_acquisition_config'
    )

    timing_fields = (
        'bss_host_timestamp_100ns',
        'scan_started_unix_ns',
        'scan_read_finished_unix_ns',
        'bss_freshness_evidence',
    )

    timing = {
        name: raw_metadata[name]
        for name in timing_fields
        if name in raw_metadata
    }

    return {
        'configuration': config,
        'windows_timing': timing or None,
    }


def validate_acquisition_evidence(
    report: dict,
    record_ids: set[str],
) -> dict | None:
    """Validate observation-level acquisition evidence."""

    if 'acquisition_evidence' not in report:
        return None

    evidence = report['acquisition_evidence']

    if (
        not isinstance(evidence, dict)
        or set(evidence) != record_ids
    ):
        raise ValueError(
            "Invalid acquisition evidence"
        )

    for entry in evidence.values():
        if (
            not isinstance(entry, dict)
            or set(entry) != {
                'configuration',
                'windows_timing',
            }
        ):
            raise ValueError(
                "Invalid acquisition evidence"
            )

        config = entry['configuration']

        if config is not None:
            required = {
                'source',
                'requested_at_utc',
                'periodic_enabled',
                'configured_interval_seconds',
                'configured_interface_matches',
                'collector_timeout_seconds',
            }

            if (
                not isinstance(config, dict)
                or set(config) != required
                or config['source'] not in (
                    'MANUAL', 'PERIODIC'
                )
                or type(config['periodic_enabled']) is not bool
                or type(
                    config['configured_interface_matches']
                ) is not bool
                or type(
                    config['configured_interval_seconds']
                ) is not int
                or not 120 <= (
                    config['configured_interval_seconds']
                ) <= 86400
                or type(
                    config['collector_timeout_seconds']
                ) is not int
                or config['collector_timeout_seconds'] <= 0
            ):
                raise ValueError(
                    "Invalid acquisition evidence"
                )

            try:
                stamp = datetime.fromisoformat(
                    config['requested_at_utc'].replace(
                        'Z', '+00:00'
                    )
                )

                if stamp.utcoffset() != timedelta(0):
                    raise ValueError()

            except (
                ValueError,
                TypeError,
                AttributeError,
            ) as exc:
                raise ValueError(
                    "Invalid acquisition evidence"
                ) from exc

        timing = entry['windows_timing']

        if timing is not None:
            required = {
                'bss_host_timestamp_100ns',
                'scan_started_unix_ns',
                'scan_read_finished_unix_ns',
                'bss_freshness_evidence',
            }

            if (
                not isinstance(timing, dict)
                or set(timing) != required
                or any(
                    type(timing[name]) is not int
                    or timing[name] < 0
                    for name in (
                        'bss_host_timestamp_100ns',
                        'scan_started_unix_ns',
                        'scan_read_finished_unix_ns',
                    )
                )
                or not isinstance(
                    timing['bss_freshness_evidence'], str
                )
                or not re.fullmatch(
                    r'[A-Z0-9_]{1,100}',
                    timing['bss_freshness_evidence'],
                )
            ):
                raise ValueError(
                    "Invalid acquisition evidence"
                )

    return evidence