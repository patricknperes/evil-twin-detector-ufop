"""Authenticated synthetic exports exercise qualification, never RF efficacy."""
from copy import deepcopy
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json

import pytest

from research.datasets.pipeline.local_collection import DATASET_ID, assemble, canonical_json
from research.datasets.pipeline.qualification import qualify_pilot, FILETIME_EPOCH
from research.datasets.pipeline.records import convert_row

KEY = bytes(range(32))
COMMIT = 'a' * 40
SID = 'b' * 64
BASE = datetime(2026, 1, 1, tzinfo=timezone.utc)


def stamp(seconds):
    return (BASE + timedelta(seconds=seconds)).isoformat()


def fixture():
    names = ('observed_at', 'session_id', 'environment_id', 'source_ap_id', 'monitor_id',
             'ssid', 'bssid', 'rssi_dbm', 'channel', 'frequency_mhz', 'security_protocol')
    mapping = {'dataset_id': DATASET_ID, 'time_zone': 'UTC', 'source_platform': 'WINDOWS',
               'fields': {n:n for n in names}}
    rows, evidence = [], {}
    for i in range(10):
        seconds = 120 + i * 123
        row = asdict(convert_row(dict(observed_at=stamp(seconds+4), session_id=f'scan-{i}',
            environment_id='fixture-env', source_ap_id='fixture-ap', monitor_id='fixture-monitor',
            ssid='fixture-only', bssid='02:00:00:00:00:01', rssi_dbm=-50-i, channel=36,
            frequency_mhz=5180, security_protocol='WPA2'), i+1, mapping, KEY))
        rows.append(row)
        start = int(BASE.timestamp()+seconds+1)*10**9
        evidence[row['record_digest']] = {
            'configuration': {'source':'PERIODIC', 'requested_at_utc':stamp(seconds), 'periodic_enabled':True,
                'configured_interface_matches':True, 'configured_interval_seconds':120, 'collector_timeout_seconds':15},
            'windows_timing': {'bss_host_timestamp_100ns':FILETIME_EPOCH+(start+10**9)//100,
                'scan_started_unix_ns':start, 'scan_read_finished_unix_ns':start+2*10**9,
                'bss_freshness_evidence':'BSS_HOST_TIMESTAMP_IN_SCAN_WINDOW'}}
    report = {'schema':'etd-local-observation-export-1.0.0', 'session_export_version':1,
        'dataset_id':DATASET_ID, 'source_kind':'PRIVATE_CLOSED_SESSION_SNAPSHOT', 'session_purpose':'PILOT',
        'experimental_session_digest':SID, 'environment_digest':rows[0]['environment_digest'],
        'key_namespace':hmac.new(KEY, ('etd-key-namespace-v1\0'+DATASET_ID).encode(), hashlib.sha256).hexdigest(),
        'training_status':'BLOCKED', 'normality_evidence':'UNVERIFIED', 'training_eligible_count':0,
        'target_scans':10, 'planned_interval_seconds':120, 'started_at_utc':stamp(0), 'ended_at_utc':stamp(1250),
        'counts':dict(exported=10, total_scans=10, matched_scans=10, completed_scans=10,
            failed_or_cancelled_scans=0, missing_scans=0, multiple_match_scans=0, pending_scans=0),
        'collector_versions':{'2.0.0-v23':10}, 'freshness_counts':{'reported_fresh':10},
        'source_provenance':{'unrecorded_count':0, 'entries':[{'count':10, 'metadata':{
            'schema_version':1, 'git_commit':COMMIT, 'working_tree_state':'CLEAN',
            'captured_at_utc':stamp(-1), 'capture_scope':'SCANNER_INITIALIZATION'}}]},
        'acquisition_evidence':evidence}
    return rows, report


def write(root, rows, report):
    folder = root/SID; folder.mkdir(parents=True, exist_ok=True)
    data = b''.join(canonical_json(r)+b'\n' for r in rows)
    report = deepcopy(report); report['export_sha256'] = hashlib.sha256(data).hexdigest()
    report['report_hmac_sha256'] = hmac.new(KEY, b'etd-session-report-v1\0'+canonical_json(report), hashlib.sha256).hexdigest()
    (folder/'observations.jsonl').write_bytes(data)
    (folder/'observations.jsonl.quality.json').write_bytes(canonical_json(report)+b'\n')
    return folder


def test_pilot_pass_is_read_only_and_never_authorizes(tmp_path):
    rows, report = fixture(); folder = write(tmp_path, rows, report)
    before = {p.name:p.read_bytes() for p in folder.iterdir()}
    result = qualify_pilot(tmp_path, SID, KEY, COMMIT)
    assert result['status'] == 'TECHNICAL_CHECKS_PASSED_REVIEW_REQUIRED'
    assert all(result['checks'].values()) and result['coverage'] == 1
    assert result['request_gap_min_seconds'] == 123
    assert not result['training_approved'] and not result['campaign_authorized'] and not result['model_activated']
    assert before == {p.name:p.read_bytes() for p in folder.iterdir()}
    with pytest.raises(ValueError, match='Session purpose incompatible'):
        assemble(tmp_path, tmp_path/'forbidden', KEY, [SID])
    assert not (tmp_path/'forbidden').exists()


@pytest.mark.parametrize('scenario, failed', [
    ('dirty','clean_expected_checkout'), ('old_commit','clean_expected_checkout'),
    ('old_collector','collector_version'), ('missing_evidence','request_times_recorded'),
    ('wrong_interval','target_and_configuration'), ('late_request','request_gap_window'),
    ('bad_timestamp','timing_evidence_consistent'), ('count_mismatch','freshness_count_consistent'),
    ('bad_radio','proposed_minimum_coverage'), ('non_windows','windows_single_target_monitor'),
    ('outside_session','session_time_order'), ('two_monitors','windows_single_target_monitor'),
])
def test_pilot_blocks_deviations(tmp_path, scenario, failed):
    rows, report = fixture(); first = report['acquisition_evidence'][rows[0]['record_digest']]
    metadata = report['source_provenance']['entries'][0]['metadata']
    if scenario == 'dirty': metadata['working_tree_state'] = 'DIRTY'
    if scenario == 'old_commit': metadata['git_commit'] = 'c'*40
    if scenario == 'old_collector': report['collector_versions'] = {'2.0.0-v22':10}
    if scenario == 'missing_evidence': report.pop('acquisition_evidence')
    if scenario == 'wrong_interval': first['configuration']['configured_interval_seconds'] = 180
    if scenario == 'late_request': first['configuration']['requested_at_utc'] = stamp(60)
    if scenario == 'bad_timestamp': first['windows_timing']['bss_host_timestamp_100ns'] = 0
    if scenario == 'count_mismatch': report['freshness_counts'] = {'cached':10}
    if scenario == 'bad_radio': rows[0]['rssi_dbm'] = rows[1]['rssi_dbm'] = 0
    if scenario == 'non_windows': rows[0]['source_platform'] = 'LINUX'
    if scenario == 'outside_session': rows[0]['observed_at_utc'] = stamp(-2)
    if scenario == 'two_monitors': rows[0]['monitor_digest'] = 'f'*64
    write(tmp_path, rows, report)
    result = qualify_pilot(tmp_path, SID, KEY, COMMIT)
    assert result['status'] == 'BLOCKED_TECHNICAL_CHECKS'
    assert failed in result['failed_checks']
    assert result['campaign_authorized'] is False


@pytest.mark.parametrize('purpose', ['NORMAL_CAMPAIGN','CONTROLLED_LAB','LEGACY_UNCLASSIFIED'])
def test_only_pilot_is_accepted(tmp_path, purpose):
    rows, report = fixture(); report['session_purpose'] = purpose
    write(tmp_path, rows, report)
    with pytest.raises(ValueError, match='PILOT'):
        qualify_pilot(tmp_path, SID, KEY, COMMIT)


def test_wrong_key_and_mutation_are_rejected(tmp_path):
    rows, report = fixture(); folder = write(tmp_path, rows, report)
    with pytest.raises(ValueError, match='authentication'):
        qualify_pilot(tmp_path, SID, b'z'*32, COMMIT)
    path = folder/'observations.jsonl'
    path.write_bytes(path.read_bytes()+b' ')
    with pytest.raises(ValueError, match='integrity'):
        qualify_pilot(tmp_path, SID, KEY, COMMIT)


def test_repeated_scan_is_rejected(tmp_path):
    rows, report = fixture(); rows[1]['session_digest'] = rows[0]['session_digest']
    write(tmp_path, rows, report)
    with pytest.raises(ValueError, match='Repeated'):
        qualify_pilot(tmp_path, SID, KEY, COMMIT)


def test_one_cached_observation_is_counted_but_not_eligible(tmp_path):
    rows, report = fixture()
    timing = report['acquisition_evidence'][rows[0]['record_digest']]['windows_timing']
    timing['bss_freshness_evidence'] = 'BSS_HOST_TIMESTAMP_BEFORE_SCAN'
    timing['bss_host_timestamp_100ns'] = FILETIME_EPOCH+timing['scan_started_unix_ns']//100-1
    rows[0]['quality_flags'] = ['SCAN_CACHED_OBSERVATION']
    report['freshness_counts'] = {'reported_fresh':9, 'cached':1}
    write(tmp_path, rows, report)
    result = qualify_pilot(tmp_path, SID, KEY, COMMIT)
    assert result['coverage'] == .9 and not result['failed_checks']
    assert not result['campaign_authorized']
