"""Controlled single-AP export must never mix another adapter, AP or old scans."""

import hashlib
import json
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from export_local_observations import ControlledSelection, ExportBlocked, export_profile, parse_utc
from verify_local_export import verify_export

KEY = bytes(range(32))
INTEL = '00000000-0000-4000-8000-000000000001'
DLINK = '00000000-0000-4000-8000-000000000002'
BSSID = '02:00:00:00:00:15'


def selection(expected=10, start='2026-11-23T20:37:00Z'):
    return ControlledSelection(
        ssid='ETD_TEST_HOTSPOT', bssid=BSSID, interface_id=INTEL, source='PERIODIC',
        start_utc=parse_utc(start), end_utc=parse_utc('2026-11-23T21:00:00Z'),
        expected_scans=expected,
    )


def profile(tmp_path):
    folder = tmp_path / 'profile'
    folder.mkdir()
    with sqlite3.connect(folder / 'evil_twin_detector.sqlite3') as conn:
        conn.executescript('''
          CREATE TABLE local_scan(scan_id TEXT PRIMARY KEY, platform TEXT,
              interface_id TEXT, requested_at_utc TEXT, status TEXT, source TEXT);
          CREATE TABLE wifi_observation(observation_id TEXT PRIMARY KEY,
              scan_id TEXT, captured_at_utc TEXT, platform TEXT, interface_id TEXT,
              ssid TEXT, bssid TEXT, signal_dbm REAL, channel INT,
              frequency_mhz INT, security_protocol TEXT, is_cached INT,
              availability_flags TEXT, quality_flags TEXT);
        ''')

        def add(scan_id, interface, when, source, ssid, bssid):
            conn.execute('INSERT INTO local_scan VALUES (?,?,?,?,?,?)',
                         (scan_id, 'WINDOWS', interface, when, 'COMPLETED', source))
            conn.execute('INSERT INTO wifi_observation VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                         ('obs-' + scan_id, scan_id, when, 'WINDOWS', interface, ssid,
                          bssid, -40, 161, 5805, 'WPA2/WPA3', None,
                          json.dumps({'is_cached': 'FRESHNESS_NOT_VERIFIED_BY_PLATFORM'}),
                          '[]'))

        for n in range(10):
            add(f'intel-{n}', INTEL, f'2026-11-23T20:{37+2*n}:33Z', 'PERIODIC',
                'ETD_TEST_HOTSPOT', BSSID if n != 5 else '02:00:00:00:00:99')
        add('dlink', DLINK, '2026-11-23T20:37:33Z', 'PERIODIC', 'ETD_TEST_HOTSPOT', BSSID)
        add('manual', INTEL, '2026-11-23T20:46:33Z', 'MANUAL', 'ETD_TEST_HOTSPOT', BSSID)
        add('old', INTEL, '2026-11-22T20:46:33Z', 'PERIODIC', 'ETD_TEST_HOTSPOT', BSSID)
        add('neighbor', DLINK, '2026-11-23T20:54:33Z', 'PERIODIC', 'ETD_TEST_NEIGHBOR', BSSID)
        # Same scan may contain multiple observations (another AP with same SSID).
        conn.execute('INSERT INTO wifi_observation VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                     ('other-ap-same-ssid', 'intel-0', '2026-11-23T20:37:33Z',
                      'WINDOWS', INTEL, 'ETD_TEST_HOTSPOT', '02:00:00:00:00:10', -60, 1, 2412,
                      'OPEN', None, '{}', '[]'))
    return folder


def test_controlled_export_scopes_scan_adapter_bssid_and_time(tmp_path):
    folder = profile(tmp_path)
    output = tmp_path / 'hotspot.jsonl'
    summary = export_profile(folder, output, 'ETD_TEST_ENVIRONMENT', KEY, selection())
    assert summary['selection_mode'] == 'CONTROLLED_SINGLE_AP'
    assert summary['counts']['source_observations'] == 15
    assert summary['counts']['selected_scans'] == 10
    assert summary['counts']['scans_with_target_observations'] == 9
    assert summary['counts']['scans_without_target_observations'] == 1
    assert summary['counts']['exported'] == 9
    raw = output.read_text(encoding='utf-8')
    assert all(x not in raw for x in ('ETD_TEST_HOTSPOT', BSSID, INTEL, DLINK, 'ETD_TEST_ENVIRONMENT', 'ETD_TEST_NEIGHBOR'))
    assert all(x not in json.dumps(summary) for x in ('ETD_TEST_HOTSPOT', BSSID, INTEL, DLINK))
    lines = [json.loads(line) for line in raw.splitlines()]
    assert len({row['ap_digest'] for row in lines}) == 1
    assert len({row['session_digest'] for row in lines}) == 9
    assert all(row['normality_label'] == 'unverified' and row['training_approved'] is False for row in lines)
    assert all('SCAN_FRESHNESS_NOT_VERIFIED' in row['quality_flags'] for row in lines)
    assert verify_export(output)['integrity'] == 'OK'
    assert hashlib.sha256(output.read_bytes()).hexdigest() == summary['export_sha256']
    with sqlite3.connect(folder / 'evil_twin_detector.sqlite3') as conn:
        assert conn.execute('SELECT COUNT(*) FROM wifi_observation').fetchone()[0] == 15


def test_selection_fails_closed_if_scan_count_differs(tmp_path):
    folder = profile(tmp_path)
    with pytest.raises(ExportBlocked, match='Scan count mismatch'):
        export_profile(folder, tmp_path / 'experiment.jsonl', 'ETD_TEST_ENVIRONMENT', KEY, selection(expected=11))
    assert not (tmp_path / 'experiment.jsonl').exists()
    assert not (tmp_path / 'experiment.jsonl.writing').exists()


def test_selection_fails_closed_when_time_window_changes(tmp_path):
    folder = profile(tmp_path)
    with pytest.raises(ExportBlocked, match='Scan count mismatch'):
        export_profile(folder, tmp_path / 'experiment.jsonl', 'ETD_TEST_ENVIRONMENT', KEY,
                       selection(start='2026-11-23T20:43:00Z'))


def test_selection_rejects_bad_bssid_timezone_and_source(tmp_path):
    folder = profile(tmp_path)
    with pytest.raises(ExportBlocked, match='UTC'):
        parse_utc('2026-11-23T20:37:00')
    from dataclasses import replace
    with pytest.raises(ExportBlocked, match='BSSID filter'):
        export_profile(folder, tmp_path / 'bad.jsonl', 'ETD_TEST_ENVIRONMENT', KEY,
                       replace(selection(), bssid='invalid'))
    with pytest.raises(ExportBlocked, match='PERIODIC'):
        export_profile(folder, tmp_path / 'bad.jsonl', 'ETD_TEST_ENVIRONMENT', KEY,
                       replace(selection(), source='MANUAL'))
