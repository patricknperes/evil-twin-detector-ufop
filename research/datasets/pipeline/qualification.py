"""Read-only qualification of a new Windows PILOT export, never a training approval.

The authenticated report is operator-controlled evidence, not attestation of RF
truth, exact cadence, physical AP identity, or independently verified normality.
"""
from __future__ import annotations

import hashlib
import hmac
import json
from collections import Counter
from dataclasses import fields
from datetime import datetime, timezone
from pathlib import Path

from research.features.extraction import extract_features, freshness_reason, read_schema
from .local_collection import DATASET_ID, SHA, canonical_json
from .provenance import (validate_acquisition_evidence, validate_collector_provenance,
                         validate_source_provenance)
from .records import CanonicalRecord
from .session_policy import protocol_review, session_purpose

COLLECTOR = '2.0.0-v23'
PROFILE = 'radio_frequency_v1'
TARGET = 10
INTERVAL = 120
FILETIME_EPOCH = 116444736000000000


def _utc(value):
    if not isinstance(value, str):
        raise ValueError('Invalid UTC timestamp')
    parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.utcoffset() != timezone.utc.utcoffset(None):
        raise ValueError('Invalid UTC timestamp')
    return parsed


def _read(path, limit):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > limit:
        raise ValueError('Missing, unsafe or oversized export file')
    with path.open('rb') as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError('Oversized export file')
    return data


def _timing_class(entry):
    """Recheck recorded wall-clock ordering, not the unexported monotonic clock."""
    if entry is None:
        return 'unverified'
    ticks = entry['bss_host_timestamp_100ns']
    start = entry['scan_started_unix_ns']
    end = entry['scan_read_finished_unix_ns']
    reason = entry['bss_freshness_evidence']
    received = (ticks - FILETIME_EPOCH) * 100
    if (reason == 'BSS_HOST_TIMESTAMP_IN_SCAN_WINDOW' and ticks > FILETIME_EPOCH
            and start <= received <= end):
        return 'reported_fresh'
    if (reason == 'BSS_HOST_TIMESTAMP_BEFORE_SCAN' and ticks > FILETIME_EPOCH
            and received < start <= end):
        return 'cached'
    if (reason == 'BSS_HOST_CLOCK_UNCERTAIN'
            or (reason == 'BSS_HOST_TIMESTAMP_INVALID' and ticks <= FILETIME_EPOCH)
            or (reason == 'BSS_HOST_TIMESTAMP_FUTURE' and ticks > FILETIME_EPOCH and received > end)):
        return 'unverified'
    return 'inconsistent'


def qualify_pilot(exports_root: Path, session_id: str, key: bytes, expected_commit: str) -> dict:
    """Authenticate exactly one pilot; report technical checks without writing data."""
    if (len(key) != 32 or not SHA.fullmatch(session_id)
            or len(expected_commit) != 40 or any(c not in '0123456789abcdef' for c in expected_commit)):
        raise ValueError('Explicit pilot digest, private key and expected Git commit required')
    folder = exports_root / session_id
    if exports_root.is_symlink() or folder.is_symlink() or not folder.is_dir():
        raise ValueError('Missing or unsafe export directory')
    data = _read(folder / 'observations.jsonl', 10_000_000)
    report_bytes = _read(folder / 'observations.jsonl.quality.json', 1_000_000)
    report = json.loads(report_bytes)
    if not isinstance(report, dict):
        raise ValueError('Invalid export report')
    mac = report.pop('report_hmac_sha256', '')
    expected_mac = hmac.new(key, b'etd-session-report-v1\0' + canonical_json(report), hashlib.sha256).hexdigest()
    if not isinstance(mac, str) or not hmac.compare_digest(mac, expected_mac):
        raise ValueError('Report authentication failed')
    namespace = hmac.new(key, ('etd-key-namespace-v1\0' + DATASET_ID).encode(), hashlib.sha256).hexdigest()
    if (report.get('schema') != 'etd-local-observation-export-1.0.0'
            or report.get('session_export_version') != 1 or report.get('dataset_id') != DATASET_ID
            or report.get('source_kind') != 'PRIVATE_CLOSED_SESSION_SNAPSHOT'
            or report.get('experimental_session_digest') != session_id
            or report.get('key_namespace') != namespace
            or report.get('export_sha256') != hashlib.sha256(data).hexdigest()
            or report.get('training_status') != 'BLOCKED' or report.get('normality_evidence') != 'UNVERIFIED'
            or report.get('training_eligible_count') != 0):
        raise ValueError('Invalid authenticated export identity, integrity or governance')
    if session_purpose(report) != 'PILOT':
        raise ValueError('Qualification requires a newly classified PILOT session')
    rows = [json.loads(line) for line in data.splitlines()]
    if not rows or not data.endswith(b'\n') or len(rows) != report['counts']['exported']:
        raise ValueError('Invalid exported record count')
    keys = {f.name for f in fields(CanonicalRecord)}
    ids = set()
    scan_ids = set()
    for row in rows:
        if (not isinstance(row, dict) or set(row) != keys or row['dataset_id'] != DATASET_ID
                or row['normality_label'] != 'unverified' or row['training_approved'] is not False
                or row['environment_digest'] != report['environment_digest']
                or any(not isinstance(row[f], str) or not SHA.fullmatch(row[f])
                       for f in ('record_digest', 'environment_digest', 'session_digest', 'ap_digest', 'monitor_digest', 'bssid_digest', 'ssid_digest'))):
            raise ValueError('Invalid canonical pilot identity or governance')
        if row['record_digest'] in ids or row['session_digest'] in scan_ids:
            raise ValueError('Repeated observation or scan in pilot')
        ids.add(row['record_digest']); scan_ids.add(row['session_digest'])
        _utc(row['observed_at_utc'])
    n = len(rows)
    versions = validate_collector_provenance(report, n)
    provenance = validate_source_provenance(report, n)
    evidence = validate_acquisition_evidence(report, ids)
    protocol = protocol_review(report, evidence)
    start = _utc(report['started_at_utc']); end = _utc(report['ended_at_utc'])
    checks = {}
    checks['windows_single_target_monitor'] = (all(r['source_platform'] == 'WINDOWS' for r in rows)
        and all(len({r[f] for r in rows}) == 1 for f in ('ap_digest', 'bssid_digest', 'ssid_digest', 'monitor_digest')))
    checks['collector_version'] = versions == {COLLECTOR: n}
    checks['clean_expected_checkout'] = bool(provenance and provenance['unrecorded_count'] == 0
        and all(e['metadata']['git_commit'] == expected_commit and e['metadata']['working_tree_state'] == 'CLEAN'
                and _utc(e['metadata']['captured_at_utc']) <= start for e in provenance['entries']))
    checks['target_and_configuration'] = (n == TARGET and report['target_scans'] == TARGET
        and report['planned_interval_seconds'] == INTERVAL and not protocol['deviations']
        and report['counts']['completed_scans'] == TARGET)
    checks['session_time_order'] = start < end and all(start <= _utc(r['observed_at_utc']) <= end for r in rows)
    configs = [entry['configuration'] for entry in (evidence or {}).values()]
    checks['request_times_recorded'] = (len(configs) == n and all(cfg is not None and
        start <= _utc(cfg['requested_at_utc']) <= end for cfg in configs))
    gaps = []
    if checks['request_times_recorded']:
        times = sorted(_utc(cfg['requested_at_utc']) for cfg in configs)
        gaps = [(b-a).total_seconds() for a,b in zip(times, times[1:])]
    # Qualification planning window, not a guarantee of exact cadence. Explicit
    # proposed tolerance: up to 30 s late and 1 s early; no timestamp repair.
    checks['request_gap_window'] = len(gaps) == TARGET - 1 and all(119 <= g <= 150 for g in gaps)
    classes = Counter()
    consistent = True
    fresh_ids = set()
    for row in rows:
        rid = row['record_digest']
        item = (evidence or {}).get(rid) or {}
        kind = _timing_class(item.get('windows_timing'))
        classes[kind] += 1
        flag = freshness_reason(row)
        expected_flag = {'reported_fresh': None, 'cached': 'CACHED_OBSERVATION', 'unverified': 'FRESHNESS_NOT_VERIFIED'}.get(kind)
        if kind == 'inconsistent' or flag != expected_flag:
            consistent = False
        if kind == 'reported_fresh' and flag is None:
            fresh_ids.add(rid)
        cfg = item.get('configuration'); timing = item.get('windows_timing')
        if cfg is None or timing is None:
            consistent = False
        elif timing['scan_read_finished_unix_ns'] < timing['scan_started_unix_ns']:
            consistent = False
        else:
            # Exported observed_at_utc is truncated to milliseconds. Allow that
            # truncation only when comparing the collector read and observation.
            requested_ns = int(_utc(cfg['requested_at_utc']).timestamp() * 1_000_000) * 1000
            observed_ns = int(_utc(row['observed_at_utc']).timestamp() * 1_000_000) * 1000
            if not (requested_ns - 1000 <= timing['scan_started_unix_ns']
                    <= timing['scan_read_finished_unix_ns'] <= observed_ns + 1_000_000):
                consistent = False
    checks['timing_evidence_consistent'] = consistent
    checks['freshness_count_consistent'] = dict(classes) == report.get('freshness_counts')
    extracted = extract_features(rows, PROFILE)
    eligible = sum(r.eligibility == 'ELIGIBLE' and r.record_digest in fresh_ids for r in extracted)
    coverage = eligible / n
    checks['proposed_minimum_coverage'] = coverage >= read_schema()['local_campaign_protocol']['proposed_acceptance_targets']['minimum_coverage']
    return {
        'schema': 'etd-f08-r06-pilot-qualification-v1',
        'status': 'TECHNICAL_CHECKS_PASSED_REVIEW_REQUIRED' if all(checks.values()) else 'BLOCKED_TECHNICAL_CHECKS',
        'checked_at_utc': datetime.now(timezone.utc).isoformat(),
        'expected_commit': expected_commit, 'session_digest': session_id,
        'export_sha256': report['export_sha256'], 'report_sha256': hashlib.sha256(report_bytes).hexdigest(),
        'feature_schema_version': read_schema()['schema_version'], 'collector_version_expected': COLLECTOR,
        'checks': checks, 'failed_checks': [name for name, ok in checks.items() if not ok],
        'counts': {'exported': n, 'eligible_with_timing': eligible}, 'coverage': coverage,
        'freshness_counts': dict(classes), 'request_gap_min_seconds': min(gaps) if gaps else None,
        'request_gap_max_seconds': max(gaps) if gaps else None,
        'training_approved': False, 'campaign_authorized': False, 'model_activated': False,
        'limitations': ['PILOT only; never included in campaign dataset',
            'HMAC proves consistency relative to local key, not ground truth',
            'Git metadata is captured at scanner initialization, not attestation of loaded bytes',
            'Windows host timestamp ordering is checked; monotonic clock evidence is not exported',
            '119–150 s request gap and 90% coverage are proposed qualification targets',
            'Physical equipment, authorization, permissions and protocol require manual review'],
    }
