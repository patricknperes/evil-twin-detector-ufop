
"""Immutable, private exports of the exact v16 closed-session snapshot."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import math
import re
import shutil

from collections import Counter
from dataclasses import asdict
from pathlib import Path
from uuid import uuid4

from research.datasets.pipeline.records import convert_row
from research.datasets.pipeline.session_policy import session_purpose
from research.datasets.pipeline.provenance import (
    validate_collector_provenance,
    validate_source_entry,
    validate_source_provenance,
    build_acquisition_evidence,
    validate_acquisition_evidence,
)

DATASET_ID = 'etd_local_scientific_sessions_v1'


class ScienceExportError(ValueError):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def export_state(root: Path, session_id: str):
    """Read-only status; validate existing bytes without creating or repairing files."""

    try:
        key = key_from_env()
    except ValueError:
        return {'status': 'KEY_REQUIRED'}

    namespace = digest(
        key, 'etd-key-namespace-v1', DATASET_ID
    )

    namespace_file = root / '.key-namespace'

    sid = digest(
        key, 'etd-experimental-session-v1', session_id
    )

    destination = root / sid
    path = destination / 'observations.jsonl'
    report_path = destination / 'observations.jsonl.quality.json'

    try:
        if root.is_symlink() or namespace_file.is_symlink():
            return {'status': 'INVALID'}

        if namespace_file.exists():
            if (
                namespace_file.stat().st_size != 64
                or namespace_file.read_text(encoding='ascii') != namespace
            ):
                return {'status': 'KEY_MISMATCH'}

        elif root.exists() and any(root.iterdir()):
            return {'status': 'INVALID'}

        if destination.is_symlink():
            return {'status': 'INVALID'}

        if not destination.exists():
            return {'status': 'NOT_EXPORTED'}

        if any(
            p.is_symlink() or not p.is_file()
            for p in (path, report_path)
        ):
            return {'status': 'INVALID'}

        if (
            path.stat().st_size > 10_000_000
            or report_path.stat().st_size > 1_000_000
        ):
            return {'status': 'INVALID'}

        data = path.read_bytes()

        report = json.loads(
            report_path.read_bytes()
        )

        mac = report.pop('report_hmac_sha256', '')

        sha = hashlib.sha256(data).hexdigest()

        count = report['counts']['exported']

        if (
            not isinstance(mac, str)
            or not hmac.compare_digest(
                mac, report_mac(key, report)
            )
            or report.get('schema')
            != 'etd-local-observation-export-1.0.0'
            or report.get('session_export_version') != 1
            or report.get('dataset_id') != DATASET_ID
            or report.get('experimental_session_digest') != sid
            or report.get('key_namespace') != namespace
            or report.get('export_sha256') != sha
            or report.get('training_status') != 'BLOCKED'
            or report.get('normality_evidence') != 'UNVERIFIED'
            or report.get('training_eligible_count') != 0
            or not data.endswith(b'\n')
            or type(count) is not int
            or count <= 0
            or len(data.splitlines()) != count
        ):
            return {'status': 'INVALID'}

        validate_collector_provenance(
            report, count
        )

        validate_source_provenance(
            report, count
        )

        validate_acquisition_evidence(
            report,
            {
                json.loads(line)['record_digest']
                for line in data.splitlines()
            },
        )

        purpose = session_purpose(report)
        return {
            'status': 'EXPORTED',
            'session_purpose': purpose,
            'experimental_session_digest': sid,
            'file_path': str(path),
            'report_path': str(report_path),
            'records': count,
            'sha256': sha,
        }

    except (
        ValueError,
        OSError,
        TypeError,
        KeyError,
        AttributeError,
    ):
        return {'status': 'INVALID'}


def key_from_env():
    value = os.getenv(
        'ETD_DATASET_PSEUDONYM_KEY', ''
    )

    if not re.fullmatch(
        '[a-fA-F0-9]{64}', value
    ):
        raise ScienceExportError(
            'SCIENCE_EXPORT_KEY_REQUIRED'
        )

    return bytes.fromhex(value)


def digest(key, domain, value):
    return hmac.new(
        key,
        (domain + '\0' + value).encode('utf-8'),
        hashlib.sha256,
    ).hexdigest()


def canonical_json(value):
    return json.dumps(
        value,
        sort_keys=True,
        ensure_ascii=False,
        allow_nan=False,
        separators=(',', ':'),
    ).encode('utf-8')


def report_mac(key, report):
    return hmac.new(
        key,
        b'etd-session-report-v1\0' + canonical_json(report),
        hashlib.sha256,
    ).hexdigest()


def export_session(
    root: Path,
    key: bytes,
    environment,
    ap,
    session,
    snapshot,
    observations,
):
    if not observations:
        raise ValueError(
            'No target observations in closed session'
        )

    if len(observations) != len(snapshot['observation_ids']):
        raise ValueError(
            'Source observation count mismatch'
        )

    fields = (
        'observed_at',
        'session_id',
        'environment_id',
        'source_ap_id',
        'ssid',
        'bssid',
        'rssi_dbm',
        'channel',
        'frequency_mhz',
        'security_protocol',
        'monitor_id',
    )

    mapping = {
        'dataset_id': DATASET_ID,
        'time_zone': 'UTC',
        'source_platform': session.platform,
        'fields': {f: f for f in fields},
    }

    records = []
    flags = Counter()
    missing = Counter()
    freshness = Counter()
    collector_versions = Counter()
    source_entries = Counter()
    source_unrecorded = 0
    acquisition_evidence = {}

    for obs in sorted(
        observations,
        key=lambda o: (
            o.captured_at_utc,
            o.observation_id,
        ),
    ):
        version = obs.collector_version

        if (
            not isinstance(version, str)
            or not re.fullmatch(
                r"[A-Za-z0-9][A-Za-z0-9._+-]{0,99}",
                version,
            )
        ):
            raise ValueError(
                "Invalid stored collector version"
            )

        collector_versions[version] += 1

        if 'etd_source_provenance' not in obs.raw_metadata:
            source_unrecorded += 1

        else:
            source_metadata = obs.raw_metadata[
                'etd_source_provenance'
            ]

            validate_source_entry(source_metadata)

            source_entries[
                canonical_json(source_metadata)
            ] += 1

        signal = obs.signal_dbm

        invalid_signal = (
            signal is not None
            and (
                isinstance(signal, bool)
                or not isinstance(signal, (int, float))
                or not math.isfinite(signal)
                or not -140 <= signal <= 0
            )
        )

        raw = dict(
            observed_at=obs.captured_at_utc,
            session_id=obs.scan_id,
            environment_id=environment.environment_id,
            source_ap_id='observed_bssid:' + ap.bssid,
            ssid=obs.ssid,
            bssid=obs.bssid,
            rssi_dbm=None if invalid_signal else signal,
            channel=obs.channel,
            frequency_mhz=obs.frequency_mhz,
            security_protocol=obs.security_protocol,
            monitor_id=obs.interface_id,
        )

        row = asdict(
            convert_row(raw, 1, mapping, key)
        )

        # Stable observation identity independent of
        # ordering or repeated exports.
        row['record_digest'] = digest(
            key,
            'etd-observation-v1',
            obs.observation_id,
        )

        acquisition_evidence[
            row['record_digest']
        ] = build_acquisition_evidence(
            obs.raw_metadata
        )

        freshness[
            'reported_fresh'
            if obs.is_cached is False
            else 'cached'
            if obs.is_cached is True
            else 'unverified'
        ] += 1

        quality = set(row['quality_flags'])

        if invalid_signal:
            quality.add(
                'RSSI_OUTSIDE_SCIENTIFIC_RANGE'
            )

            row['availability_flags']['rssi_dbm'] = (
                'RSSI_OUTSIDE_SCIENTIFIC_RANGE'
            )

        quality.update(
            f for f in obs.quality_flags
            if isinstance(f, str)
            and re.fullmatch('[A-Z0-9_]{1,80}', f)
        )

        if obs.is_cached is True:
            quality.add(
                'SCAN_CACHED_OBSERVATION'
            )

        if (
            obs.is_cached is None
            or obs.availability_flags.get('is_cached')
        ):
            quality.add(
                'SCAN_FRESHNESS_NOT_VERIFIED'
            )

        row['quality_flags'] = sorted(quality)

        flags.update(quality)

        missing.update(
            row['availability_flags'].keys()
        )

        records.append(row)

    data = b''.join(
        canonical_json(row) + b'\n'
        for row in records
    )

    report = {
        'schema': 'etd-local-observation-export-1.0.0',
        'session_export_version': 1,
        'dataset_id': DATASET_ID,
        'source_kind': 'PRIVATE_CLOSED_SESSION_SNAPSHOT',
        'session_purpose': session.purpose,

        'export_sha256': hashlib.sha256(
            data
        ).hexdigest(),

        'counts': {
            'exported': len(records),
            **snapshot['progress'],
        },

        'missing_fields': dict(missing),
        'quality_flags': dict(flags),
        'freshness_counts': dict(freshness),

        'collector_versions': dict(
            sorted(collector_versions.items())
        ),

        'acquisition_evidence': acquisition_evidence,

        'source_provenance': {
            'unrecorded_count': source_unrecorded,
            'entries': [
                {
                    'metadata': json.loads(metadata),
                    'count': count,
                }
                for metadata, count in sorted(
                    source_entries.items()
                )
            ],
        },

        'normality_evidence': 'UNVERIFIED',
        'training_status': 'BLOCKED',
        'training_eligible_count': 0,

        'environment_digest': records[0][
            'environment_digest'
        ],

        'experimental_session_digest': digest(
            key,
            'etd-experimental-session-v1',
            session.session_id,
        ),

        'key_namespace': digest(
            key,
            'etd-key-namespace-v1',
            DATASET_ID,
        ),

        'source_fingerprint': snapshot[
            'source_fingerprint'
        ],

        'started_at_utc': session.started_at_utc,
        'ended_at_utc': session.ended_at_utc,
        'target_scans': session.target_scans,

        'planned_interval_seconds': (
            session.planned_interval_seconds
        ),

        'operator_metadata_digest': digest(
            key,
            'etd-operator-metadata-v1',
            canonical_json({
                'code': environment.code,
                'description': environment.description,
                'authorization_note': ap.authorization_note,
                'label': session.label,
                'condition': session.condition,
            }).decode('utf-8'),
        ),

        'session_semantics': (
            'Canonical session_digest groups individual scans; '
            'experimental_session_digest groups the closed session'
        ),

        'limitations': [
            'Operator declaration is not independent evidence',
            'Single AP selection cannot certify atomic scan context',
            'AP digest denotes observed BSSID, not verified physical identity',
            'Exports are not training approvals',
        ],
    }

    validate_acquisition_evidence(
        report,
        {
            row['record_digest']
            for row in records
        },
    )

    session_purpose(report)
    report['report_hmac_sha256'] = report_mac(
        key, report
    )

    if len(canonical_json(report)) + 1 > 1_000_000:
        raise ValueError(
            "Scientific report exceeds bounded size"
        )

    root.mkdir(
        mode=0o700,
        parents=True,
        exist_ok=True,
    )

    if root.is_symlink():
        raise ValueError(
            'Unsafe export directory'
        )

    namespace_file = root / '.key-namespace'

    if namespace_file.is_symlink():
        raise ValueError(
            'Unsafe key namespace file'
        )

    if not namespace_file.exists():
        with namespace_file.open(
            'x', encoding='ascii'
        ) as stream:
            stream.write(
                report['key_namespace']
            )

        namespace_file.chmod(0o600)

    if (
        namespace_file.read_text(encoding='ascii')
        != report['key_namespace']
    ):
        raise ScienceExportError(
            'SCIENCE_EXPORT_KEY_MISMATCH'
        )

    destination = root / report[
        'experimental_session_digest'
    ]

    if destination.exists() or destination.is_symlink():
        raise ScienceExportError(
            'SCIENCE_EXPORT_ALREADY_EXISTS'
        )

    stage = root / (
        '.writing-' + uuid4().hex
    )

    stage.mkdir(mode=0o700)

    try:
        (stage / 'observations.jsonl').write_bytes(
            data
        )

        (
            stage / 'observations.jsonl.quality.json'
        ).write_bytes(
            canonical_json(report) + b'\n'
        )

        for file in stage.iterdir():
            file.chmod(0o600)

        if (
            hashlib.sha256(
                (stage / 'observations.jsonl').read_bytes()
            ).hexdigest()
            != report['export_sha256']
        ):
            raise ValueError(
                'Stored export integrity mismatch'
            )

        stage.rename(destination)

    except Exception:
        shutil.rmtree(
            stage,
            ignore_errors=True,
        )

        raise

    return {
        'session_purpose': session.purpose,
        'experimental_session_digest': report['experimental_session_digest'],
        'file_path': str(
            destination / 'observations.jsonl'
        ),

        'report_path': str(
            destination / 'observations.jsonl.quality.json'
        ),

        'records': len(records),
        'sha256': report['export_sha256'],
        'integrity': 'OK',
        'training_status': 'BLOCKED',
    }
