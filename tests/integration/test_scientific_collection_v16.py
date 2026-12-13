"""Synthetic fixtures exercise the real local API and SQLite, not Wi-Fi efficacy."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from etd_local_api.api import create_app
from etd_local_api import scientific_collection as science
from etd_local_api.models import LocalScan, WifiObservationRow, ScientificSession, DeviceSetting, TrustedNetworkReference
from etd_local_api.settings import Settings

KEY = 'fixture-v16-' + 'x' * 48
HEADERS = {'x-etd-runtime-key': KEY}
PREFIX = '/api/v1/science'
BASE = datetime(2026, 11, 24, 1, tzinfo=timezone.utc)
AP = {'label': 'Fixture hotspot', 'ssid': 'FixtureSSID', 'bssid': '02:00:00:00:01:01',
      'authorization_note': 'Synthetic operator declaration', 'operator_authorized': True}


def stamp(seconds):
    return (BASE + timedelta(seconds=seconds)).isoformat(timespec='microseconds')


@pytest.fixture
def setup(tmp_path, monkeypatch, signed_admin_client):
    clock = [0]
    monkeypatch.setattr(science, 'now', lambda: stamp(clock[0]))
    settings = Settings(host='127.0.0.1', port=58435, token=KEY, data_dir=tmp_path / 'account-a')
    with signed_admin_client(settings) as client:
        scanner = client.app.state.scanner
        monkeypatch.setattr(scanner, 'interfaces', lambda: [SimpleNamespace(interface_id='fixture-interface')])
        yield client, clock, scanner.collector.platform.value, settings


def post(client, route, data, expected=201):
    response = client.post(PREFIX + route, json=data, headers=HEADERS)
    assert response.status_code == expected, response.text
    return response.json()


def environment(client, code='LAB_FIXTURE'):
    return post(client, '/environments', {'code': code, 'description': 'Fixture environment'})['environment_id']


def add_ap(client, env):
    result = post(client, f'/environments/{env}/access-points', AP)
    assert result['normality_evidence'] == 'UNVERIFIED'
    assert result['authorization'] == 'OPERATOR_DECLARED'
    assert result['masked_bssid'] == '**:**:**:**:01:01'
    assert 'bssid' not in result
    return result['ap_id']


def start(client, env, ap, label='A', **extra):
    return post(client, f'/environments/{env}/sessions', {'ap_id': ap, 'label': label,
        'condition': 'Synthetic fixture distance', 'interface_id': 'fixture-interface', 'target_scans': 10, 'planned_interval_seconds':120, 'purpose':'NORMAL_CAMPAIGN', **extra})


def details(client, env):
    response = client.get(PREFIX + f'/environments/{env}', headers=HEADERS)
    assert response.status_code == 200, response.text
    return response.json()


def scan(client, platform, seconds, bssids=(), *, interface='fixture-interface', source='PERIODIC', status='COMPLETED', ssid='FixtureSSID'):
    scan_id = str(uuid4())
    with client.app.state.storage.session() as db:
        db.add(LocalScan(scan_id=scan_id, platform=platform, interface_id=interface, requested_at_utc=stamp(seconds).replace('+00:00','Z'),
            finished_at_utc=stamp(seconds+1) if status not in ('RUNNING','PENDING') else None, status=status, source=source))
        db.flush()
        for i, bssid in enumerate(bssids):
            db.add(WifiObservationRow(observation_id=str(uuid4()), scan_id=scan_id, captured_at_utc=stamp(seconds+1), platform=platform,
                collector_version='fixture', interface_id=interface, ssid=ssid, bssid=bssid, signal_dbm=-40.0-i,
                channel=161, frequency_mhz=5805, security_protocol='WPA2/WPA3', raw_metadata={}, availability_flags={},
                quality_flags=['SCAN_FRESHNESS_NOT_VERIFIED'], is_cached=None))
        db.commit()
    return scan_id


def test_private_routes_and_no_approval(setup):
    client, _, _, _ = setup
    assert client.get(PREFIX+'/environments').status_code == 401
    assert client.post(PREFIX+'/environments', json={'code':'LAB','description':'fixture'}).status_code == 401
    assert client.get(PREFIX+'/environments', headers=HEADERS).json()['items'] == []
    env = environment(client)
    post(client, '/environments', {'code':'LAB_FIXTURE','description':'duplicate'}, 409)
    post(client, '/environments', {'code':'OTHER','description':'fixture','training_approved': True}, 422)
    post(client, f'/environments/{env}/access-points', {**AP, 'operator_authorized': False}, 422)
    post(client, f'/environments/{env}/access-points', {**AP, 'bssid': 'invalid'}, 422)
    ap = add_ap(client, env)
    post(client, f'/environments/{env}/access-points', AP, 409)
    other = environment(client, 'LAB_OTHER')
    req = {'ap_id': ap, 'label':'A','condition':'fixture','interface_id':'fixture-interface','target_scans':10,'planned_interval_seconds':120,'purpose':'NORMAL_CAMPAIGN'}
    post(client, f'/environments/{other}/sessions', req, 404)
    post(client, f'/environments/{env}/sessions', {**req,'interface_id':'missing'}, 422)
    post(client, f'/environments/{env}/sessions', {**req,'training_approved': True}, 422)
    s = start(client, env, ap)
    assert s['progress']['completed_scans'] == 0 and s['training_status'] == 'BLOCKED'
    post(client, f'/environments/{env}/sessions', {**req,'label':'B'}, 409)
    with client.app.state.storage.session() as db:
        assert db.scalar(select(TrustedNetworkReference)) is None
    assert client.get('/api/v1/runtime/status', headers=HEADERS).json()['model_available'] is False


def test_progress_exact_scope_and_snapshot(setup):
    client, clock, platform, _ = setup
    env = environment(client); ap = add_ap(client, env)
    scan(client, platform, -10, [AP['bssid']])
    session = start(client, env, ap)
    matched = scan(client, platform, 1, [AP['bssid'].upper()])
    scan(client, platform, 3, ['02:00:00:00:99:83'])
    scan(client, platform, 5, [AP['bssid'], AP['bssid']])
    scan(client, platform, 7, [AP['bssid']], source='MANUAL')
    scan(client, platform, 9, [AP['bssid']], interface='other-adapter')
    scan(client, 'WINDOWS' if platform=='LINUX' else 'LINUX', 10, [AP['bssid']])
    scan(client, platform, 11, [], status='FAILED')
    scan(client, platform, 13, [AP['bssid']], ssid='DifferentSSID')
    running = scan(client, platform, 15, [], status='RUNNING')
    clock[0] = 20
    s = details(client, env)['sessions'][0]
    p = s['progress']
    assert (p['total_scans'],p['completed_scans'],p['pending_scans'],p['failed_or_cancelled_scans']) == (6,4,1,1)
    assert (p['matched_scans'],p['missing_scans'],p['multiple_match_scans'],p['other_bssid_scans'],p['target_observations']) == (2,2,1,1,3)
    assert p['quality_flagged_observations'] == 3 and p['channels'] == [161]
    path = f"/sessions/{session['session_id']}/close"
    post(client, path, {'action':'FINISHED','confirm':True}, 409)
    with client.app.state.storage.session() as db:
        row = db.get(LocalScan, running); row.status = 'CANCELLED'; row.finished_at_utc = stamp(21); db.commit()
    clock[0] = 22
    post(client, path, {'action':'FINISHED','confirm':False}, 422)
    final = post(client, path, {'action':'FINISHED','confirm':True}, 200)
    assert final['status'] == 'FINISHED' and final['source_state'] == 'UNCHANGED'
    assert final['progress']['completed_scans'] == 4
    post(client, path, {'action':'CANCELLED','confirm':True}, 409)
    scan(client, platform, 23, [AP['bssid']]); clock[0] = 30
    assert details(client, env)['sessions'][0]['progress'] == final['progress']
    with client.app.state.storage.session() as db:
        obs = db.scalar(select(WifiObservationRow).where(WifiObservationRow.scan_id==matched)); obs.signal_dbm=-70; db.commit()
    assert details(client, env)['sessions'][0]['source_state'] == 'CHANGED_OR_REMOVED'
    with client.app.state.storage.session() as db:
        db.delete(db.get(LocalScan, matched)); db.commit()
        frozen = db.get(ScientificSession, session['session_id']).snapshot
        assert frozen['progress'] == final['progress'] and len(frozen['scan_ids']) == 6
    assert details(client, env)['sessions'][0]['progress'] == final['progress']
    second = start(client, env, ap, 'B'); clock[0] = 31
    cancelled = post(client, f"/sessions/{second['session_id']}/close", {'action':'CANCELLED','confirm':True}, 200)
    assert cancelled['status'] == 'CANCELLED' and cancelled['progress']['total_scans'] == 0


def test_periodic_policy_and_profile_isolation(setup, tmp_path, signed_admin_client):
    client, clock, _, _ = setup
    env = environment(client); ap = add_ap(client, env)
    with client.app.state.storage.session() as db:
        db.add(DeviceSetting(key='scanner_periodic',value={'enabled':True,'interface_id':'fixture-interface','interval_seconds':120},updated_at_utc=stamp(0))); db.commit()
    req = {'ap_id':ap,'label':'A','condition':'fixture','interface_id':'fixture-interface','target_scans':10,'planned_interval_seconds':120,'purpose':'NORMAL_CAMPAIGN'}
    post(client, f'/environments/{env}/sessions', req, 409)
    with client.app.state.storage.session() as db:
        db.get(DeviceSetting,'scanner_periodic').value={'enabled':False,'interface_id':None,'interval_seconds':120};db.commit()
    s = start(client, env, ap);clock[0]=1
    with client.app.state.storage.session() as db:
        db.get(DeviceSetting,'scanner_periodic').value={'enabled':True,'interface_id':'fixture-interface','interval_seconds':120};db.commit()
    post(client, f"/sessions/{s['session_id']}/close", {'action':'FINISHED','confirm':True}, 409)
    other = Settings(host='127.0.0.1', port=58436, token=KEY, data_dir=tmp_path/'account-b')
    with signed_admin_client(other) as isolated:
        assert isolated.get(PREFIX+'/environments', headers=HEADERS).json()['items'] == []
        assert isolated.get(PREFIX+f'/environments/{env}', headers=HEADERS).status_code == 404
        post(isolated, f"/sessions/{s['session_id']}/close", {'action':'FINISHED','confirm':True}, 404)


def test_persisted_active_session_resumes_after_restart(tmp_path, monkeypatch, signed_admin_client):
    settings = Settings(host='127.0.0.1', port=58437, token=KEY, data_dir=tmp_path/'restart')
    clock = [0]; monkeypatch.setattr(science, 'now', lambda: stamp(clock[0]))
    with signed_admin_client(settings) as client:
        scanner = client.app.state.scanner
        monkeypatch.setattr(scanner, 'interfaces', lambda:[SimpleNamespace(interface_id='fixture-interface')])
        env = environment(client); ap = add_ap(client, env); session=start(client,env,ap)
        scan(client, scanner.collector.platform.value, 1, [AP['bssid']]); clock[0]=3
    with signed_admin_client(settings) as reopened:
        s=details(reopened,env)['sessions'][0]
        assert s['session_id']==session['session_id'] and s['status']=='ACTIVE' and s['progress']['matched_scans']==1
        final=post(reopened,f"/sessions/{s['session_id']}/close",{'action':'FINISHED','confirm':True},200)
        assert final['progress']['matched_scans']==1


def test_closed_export_and_assembly(setup, monkeypatch, tmp_path):
    import json
    from pathlib import Path
    from research.datasets.pipeline.local_collection import assemble
    from scripts.verify_local_export import verify_export
    client, clock, platform, settings = setup
    monkeypatch.setenv('ETD_DATASET_PSEUDONYM_KEY','ab'*32)
    env=environment(client);ap=add_ap(client,env);s=start(client,env,ap)
    route=f"/sessions/{s['session_id']}/export"
    post(client,route,{'confirm':True},409)
    scan(client,platform,1,[AP['bssid'],'02:00:00:00:99:83'])
    scan(client,platform,3,[AP['bssid']]);scan(client,platform,5,[AP['bssid']],source='MANUAL')
    clock[0]=8
    post(client,f"/sessions/{s['session_id']}/close",{'action':'FINISHED','confirm':True},200)
    assert client.post(PREFIX+route,json={'confirm':True}).status_code==401
    post(client,route,{'confirm':True,'training_approved':True},422)
    assert details(client,env)['sessions'][0]['export_state']['status']=='NOT_EXPORTED'
    result=post(client,route,{'confirm':True})
    path=Path(result['file_path']);assert result['records']==2
    report_path = path.with_suffix('.jsonl.quality.json')
    report = json.loads(report_path.read_text(encoding='utf-8'))
    assert report['collector_versions'] == {'fixture': 2}
    assert verify_export(path)['integrity']=='OK'
    assert AP['ssid'] not in path.read_text() and AP['bssid'] not in path.read_text()
    assert all(json.loads(line)['training_approved'] is False for line in path.read_text().splitlines())
    original=path.read_bytes(); original_mtime=path.stat().st_mtime_ns
    state=details(client,env)['sessions'][0]['export_state']
    assert state['status']=='EXPORTED' and state['records']==2 and state['sha256']==result['sha256']
    assert post(client,route,{'confirm':True},409)['error']['code']=='SCIENCE_EXPORT_ALREADY_EXISTS'
    assert path.read_bytes()==original and path.stat().st_mtime_ns==original_mtime
    monkeypatch.setenv('ETD_DATASET_PSEUDONYM_KEY','cd'*32)
    assert details(client,env)['sessions'][0]['export_state']['status']=='KEY_MISMATCH'
    assert post(client,route,{'confirm':True},409)['error']['code']=='SCIENCE_EXPORT_KEY_MISMATCH'
    monkeypatch.setenv('ETD_DATASET_PSEUDONYM_KEY','ab'*32)
    root=settings.data_dir/'scientific-exports';out=tmp_path/'assembled'
    assembled=assemble(root,out,bytes.fromhex('ab'*32),[path.parent.name])
    quality = json.loads(
        (out / 'quality.json').read_text(encoding='utf-8')
    )

    assert quality['sources'][0]['collector_versions'] == {
        'fixture': 2
    }

    assert (
        quality['sources'][0]['collector_provenance_status']
        == 'RECORDED'
    )
    assert assembled['records']==2 and assembled['environments']==1 and assembled['split']['status']=='BLOCKED'
    from etd_local_api.laboratory import Laboratory, JobInput
    laboratory=Laboratory(settings.data_dir,True)
    job=laboratory.start(JobInput(operation='assemble',confirm=True,session_ids=[path.parent.name]))['id'];laboratory.worker.join(10)
    assert laboratory.jobs[job]['status']=='SUCCEEDED'
    assert laboratory.jobs[job]['result']['split']['status']=='BLOCKED'
    assert laboratory.jobs[job]['result']['records']==2
    with pytest.raises(ValueError):assemble(root,tmp_path/'wrong-key',bytes.fromhex('cd'*32),[path.parent.name])
    with pytest.raises(ValueError):assemble(root,out,bytes.fromhex('ab'*32),[path.parent.name])
    path.write_bytes(path.read_bytes()+b'{}\n')
    assert details(client,env)['sessions'][0]['export_state']['status']=='INVALID'
    assert post(client,route,{'confirm':True},409)['error']['code']=='SCIENCE_EXPORT_INVALID_OR_STORAGE'
    with pytest.raises(ValueError):assemble(root,tmp_path/'altered',bytes.fromhex('ab'*32),[path.parent.name])


def test_export_refuses_changed_snapshot_and_key(setup, monkeypatch):
    client, clock, platform, _=setup
    env=environment(client);ap=add_ap(client,env);s=start(client,env,ap)
    sid=scan(client,platform,1,[AP['bssid']]);clock[0]=3
    post(client,f"/sessions/{s['session_id']}/close",{'action':'FINISHED','confirm':True},200)
    monkeypatch.delenv('ETD_DATASET_PSEUDONYM_KEY',raising=False)
    post(client,f"/sessions/{s['session_id']}/export",{'confirm':True},409)
    monkeypatch.setenv('ETD_DATASET_PSEUDONYM_KEY','ab'*32)
    with client.app.state.storage.session() as db:
        obs=db.scalar(select(WifiObservationRow).where(WifiObservationRow.scan_id==sid));obs.signal_dbm=-78;db.commit()
    post(client,f"/sessions/{s['session_id']}/export",{'confirm':True},409)

@pytest.mark.parametrize(
    'scenario',
    [
        'mixed_versions',
        'legacy',
        'wrong_count',
        'boolean_count',
        'empty',
        'null',
        'invalid_version',
        'tampered',
        'source_count',
        'source_commit',
        'source_state',
        'source_timestamp',
        'source_duplicate',
    ],
)
def test_collector_provenance_validation(
    setup, monkeypatch, tmp_path, scenario
):
    import json
    from pathlib import Path

    from research.datasets.pipeline.local_collection import assemble
    from etd_local_api.scientific_export import (
        canonical_json,
        report_mac,
    )

    client, clock, platform, settings = setup

    key = bytes.fromhex('ab' * 32)

    monkeypatch.setenv(
        'ETD_DATASET_PSEUDONYM_KEY',
        key.hex(),
    )

    env = environment(client)
    ap = add_ap(client, env)
    session = start(client, env, ap)

    scan(client, platform, 1, [AP['bssid']])

    second_scan = scan(
        client, platform, 3, [AP['bssid']]
    )

    # Simulate observations from different collector versions.
    with client.app.state.storage.session() as db:
        observation = db.scalar(
            select(WifiObservationRow).where(
                WifiObservationRow.scan_id == second_scan
            )
        )

        observation.collector_version = 'fixture-next'

        observation.raw_metadata = {
            **observation.raw_metadata,
            'etd_source_provenance': {
                'schema_version': 1,
                'git_commit': 'a' * 40,
                'working_tree_state': 'CLEAN',
                'captured_at_utc': (
                    '2026-01-01T00:00:00+00:00'
                ),
                'capture_scope': (
                    'SCANNER_INITIALIZATION'
                ),
            },
        }

        db.commit()

    clock[0] = 8

    route = f"/sessions/{session['session_id']}"

    post(
        client,
        f'{route}/close',
        {'action': 'FINISHED', 'confirm': True},
        200,
    )

    result = post(
        client,
        f'{route}/export',
        {'confirm': True},
    )

    path = Path(result['file_path'])

    report_path = path.with_suffix(
        '.jsonl.quality.json'
    )

    report = json.loads(
        report_path.read_text(encoding='utf-8')
    )

    expected_versions = {
        'fixture': 1,
        'fixture-next': 1,
    }

    assert report['collector_versions'] == expected_versions

    provenance = report['source_provenance']

    assert provenance['unrecorded_count'] == 1
    assert len(provenance['entries']) == 1

    entry = provenance['entries'][0]

    assert entry['count'] == 1

    assert (
        entry['metadata']['git_commit'] == 'a' * 40
    )

    assert (
        entry['metadata']['working_tree_state']
        == 'CLEAN'
    )

    if scenario == 'legacy':
        report.pop('collector_versions')
        report.pop('source_provenance')

    elif scenario == 'wrong_count':
        report['collector_versions'] = {'fixture': 3}

    elif scenario == 'boolean_count':
        report['collector_versions'] = {
            'fixture': True,
            'fixture-next': 1,
        }

    elif scenario == 'empty':
        report['collector_versions'] = {}

    elif scenario == 'null':
        report['collector_versions'] = None

    elif scenario == 'invalid_version':
        report['collector_versions'] = {
            'invalid version!': 2,
        }

    elif scenario == 'tampered':
        report['collector_versions'] = {
            'another-version': 2,
        }

    elif scenario == 'source_count':
        report['source_provenance']['unrecorded_count'] = 10

    elif scenario == 'source_commit':
        report['source_provenance']['entries'][0][
            'metadata'
        ]['git_commit'] = 'invalid-commit'

    elif scenario == 'source_state':
        report['source_provenance']['entries'][0][
            'metadata'
        ]['working_tree_state'] = 'INVALID_STATE'

    elif scenario == 'source_timestamp':
        report['source_provenance']['entries'][0][
            'metadata'
        ]['captured_at_utc'] = 'invalid-date'

    elif scenario == 'source_duplicate':
        provenance = report['source_provenance']

        provenance['unrecorded_count'] = 0

        provenance['entries'].append(
            provenance['entries'][0].copy()
        )

    # Re-sign malformed metadata only to exercise semantic
    # validation independently of HMAC validation.
    if scenario not in ('mixed_versions', 'tampered'):
        report.pop('report_hmac_sha256')

        report['report_hmac_sha256'] = report_mac(
            key, report
        )

    if scenario != 'mixed_versions':
        report_path.write_bytes(
            canonical_json(report) + b'\n'
        )

    root = settings.data_dir / 'scientific-exports'
    output = tmp_path / 'assembled-provenance'

    state = details(client, env)['sessions'][0]['export_state']

    expected_state = (
        'EXPORTED'
        if scenario in ('mixed_versions', 'legacy')
        else 'INVALID'
    )

    assert state['status'] == expected_state

    if scenario in ('mixed_versions', 'legacy'):
        result = assemble(root, output, key, [path.parent.name])

        assert result['records'] == 2

        quality = json.loads(
            (output / 'quality.json').read_text(
                encoding='utf-8'
            )
        )

        source = quality['sources'][0]

        if scenario == 'legacy':
            assert source['source_provenance'] is None
        else:
            assert source['source_provenance'] == provenance

        if scenario == 'legacy':
            assert source['collector_versions'] is None

            assert (
                source['collector_provenance_status']
                == 'LEGACY_NOT_RECORDED'
            )

        else:
            assert (
                source['collector_versions']
                == expected_versions
            )

            assert (
                source['collector_provenance_status']
                == 'RECORDED'
            )

        assert quality['training_status'] == 'BLOCKED'
        assert quality['training_eligible_count'] == 0

    else:
        if scenario == 'tampered':
            expected_error = 'Report authentication failed'

        elif scenario.startswith('source_'):
            expected_error = 'Invalid source provenance'

        else:
            expected_error = 'Invalid collector provenance'

        with pytest.raises(
            ValueError, match=expected_error
        ):
            assemble(root, output, key, [path.parent.name])

        assert not output.exists()


@pytest.mark.parametrize(
    'scenario',
    [
        'valid',
        'legacy',
        'missing_record',
        'invalid_config',
        'invalid_timing',
        'tampered',
    ],
)
def test_acquisition_evidence_validation(
    setup, monkeypatch, tmp_path, scenario
):
    import json
    from pathlib import Path

    from research.datasets.pipeline.local_collection import assemble
    from etd_local_api.scientific_export import (
        canonical_json,
        report_mac,
        digest,
    )

    client, clock, platform, settings = setup
    key = bytes.fromhex('ab' * 32)

    monkeypatch.setenv(
        'ETD_DATASET_PSEUDONYM_KEY',
        key.hex(),
    )

    env = environment(client)
    ap = add_ap(client, env)
    session = start(client, env, ap)

    scan_id = scan(
        client, platform, 1, [AP['bssid']]
    )

    scan(client, platform, 3, [AP['bssid']])

    config = {
        'source': 'PERIODIC',
        'requested_at_utc': stamp(1),
        'periodic_enabled': True,
        'configured_interval_seconds': 120,
        'configured_interface_matches': True,
        'collector_timeout_seconds': 15,
    }

    # Synthetic timestamps for structural validation.
    started_ns = 1767225600000000000

    timing = {
        'bss_host_timestamp_100ns': (
            116444736000000000
            + started_ns // 100
            - 10000000
        ),
        'scan_started_unix_ns': started_ns,
        'scan_read_finished_unix_ns': (
            started_ns + 3000000000
        ),
        'bss_freshness_evidence': (
            'BSS_HOST_TIMESTAMP_BEFORE_SCAN'
        ),
    }

    with client.app.state.storage.session() as db:
        observation = db.scalar(
            select(WifiObservationRow).where(
                WifiObservationRow.scan_id == scan_id
            )
        )

        record_id = digest(
            key,
            'etd-observation-v1',
            observation.observation_id,
        )

        observation.raw_metadata = {
            **observation.raw_metadata,
            'etd_acquisition_config': config,
            **timing,
            'private_fixture': 'NOT_FOR_EXPORT',
        }

        db.commit()

    clock[0] = 8

    route = f"/sessions/{session['session_id']}"

    post(
        client,
        f'{route}/close',
        {'action': 'FINISHED', 'confirm': True},
        200,
    )

    result = post(
        client,
        f'{route}/export',
        {'confirm': True},
    )

    path = Path(result['file_path'])

    report_path = path.with_suffix(
        '.jsonl.quality.json'
    )

    report = json.loads(
        report_path.read_text(encoding='utf-8')
    )

    evidence = report['acquisition_evidence']

    record_ids = {
        json.loads(line)['record_digest']
        for line in path.read_text(
            encoding='utf-8'
        ).splitlines()
    }

    assert set(evidence) == record_ids
    assert len(evidence) == 2

    assert evidence[record_id] == {
        'configuration': config,
        'windows_timing': timing,
    }

    other_id = next(
        item for item in record_ids
        if item != record_id
    )

    assert evidence[other_id] == {
        'configuration': None,
        'windows_timing': None,
    }

    assert 'NOT_FOR_EXPORT' not in report_path.read_text(
        encoding='utf-8'
    )

    if scenario == 'legacy':
        report.pop('acquisition_evidence')

    elif scenario == 'missing_record':
        evidence.pop(record_id)

    elif scenario == 'invalid_config':
        evidence[record_id]['configuration'][
            'configured_interval_seconds'
        ] = 1

    elif scenario == 'invalid_timing':
        evidence[record_id]['windows_timing'][
            'bss_host_timestamp_100ns'
        ] = -1

    elif scenario == 'tampered':
        evidence[record_id]['configuration'][
            'configured_interval_seconds'
        ] = 180

    if scenario not in ('valid', 'tampered'):
        report.pop('report_hmac_sha256')

        report['report_hmac_sha256'] = report_mac(
            key, report
        )

    if scenario != 'valid':
        report_path.write_bytes(
            canonical_json(report) + b'\n'
        )

    state = details(client, env)['sessions'][0][
        'export_state'
    ]

    root = settings.data_dir / 'scientific-exports'
    output = tmp_path / 'assembled-acquisition'

    if scenario in ('valid', 'legacy'):
        assert state['status'] == 'EXPORTED'

        assembled = assemble(root, output, key, [path.parent.name])

        assert assembled['records'] == 2

        quality = json.loads(
            (output / 'quality.json').read_text(
                encoding='utf-8'
            )
        )

        source = quality['sources'][0]

        if scenario == 'legacy':
            assert source['acquisition_evidence'] is None
        else:
            assert source['acquisition_evidence'] == evidence

        assert quality['training_status'] == 'BLOCKED'
        assert quality['training_eligible_count'] == 0

    else:
        assert state['status'] == 'INVALID'

        expected_error = (
            'Report authentication failed'
            if scenario == 'tampered'
            else 'Invalid acquisition evidence'
        )

        with pytest.raises(
            ValueError, match=expected_error
        ):
            assemble(root, output, key, [path.parent.name])

        assert not output.exists()


def test_export_preserves_out_of_range_rssi(
    setup, monkeypatch, tmp_path
):
    import json
    from pathlib import Path

    from research.features.extraction import (
        extract_features,
    )

    client, clock, platform, settings = setup

    key = bytes.fromhex('ab' * 32)

    monkeypatch.setenv(
        'ETD_DATASET_PSEUDONYM_KEY',
        key.hex(),
    )

    env = environment(client)
    ap = add_ap(client, env)
    session = start(client, env, ap)

    scan_id = scan(
        client, platform, 1, [AP['bssid']]
    )

    scan(client, platform, 3, [AP['bssid']])

    with client.app.state.storage.session() as db:
        observation = db.scalar(
            select(WifiObservationRow).where(
                WifiObservationRow.scan_id == scan_id
            )
        )

        observation.signal_dbm = -145.0
        db.commit()

    clock[0] = 8

    route = f"/sessions/{session['session_id']}"

    post(
        client,
        f'{route}/close',
        {
            'action': 'FINISHED',
            'confirm': True,
        },
        200,
    )

    result = post(
        client,
        f'{route}/export',
        {'confirm': True},
    )

    path = Path(result['file_path'])

    records = [
        json.loads(line)
        for line in path.read_text(
            encoding='utf-8'
        ).splitlines()
    ]

    assert len(records) == 2

    affected = [
        row for row in records
        if 'RSSI_OUTSIDE_SCIENTIFIC_RANGE'
        in row['quality_flags']
    ]

    assert len(affected) == 1

    row = affected[0]

    assert row['rssi_dbm'] is None

    assert row['availability_flags']['rssi_dbm'] == (
        'RSSI_OUTSIDE_SCIENTIFIC_RANGE'
    )

    features = extract_features(
        [row],
        'radio_frequency_v1',
    )

    assert features[0].eligibility != 'ELIGIBLE'

    with client.app.state.storage.session() as db:
        original = db.scalar(
            select(WifiObservationRow).where(
                WifiObservationRow.scan_id == scan_id
            )
        )

        assert original.signal_dbm == -145.0


def test_session_purpose_is_required_and_immutable(setup):
    client, clock, platform, _ = setup
    env = environment(client)
    ap = add_ap(client, env)
    route = f'/environments/{env}/sessions'
    body = dict(ap_id=ap, label='A', condition='Fixture', interface_id='fixture-interface',
                target_scans=1, planned_interval_seconds=120)
    post(client, route, body, 422)
    post(client, route, {**body, 'purpose': 'LEGACY_UNCLASSIFIED'}, 422)
    post(client, route, {**body, 'purpose': 'UNKNOWN'}, 422)
    session = post(client, route, {**body, 'purpose': 'PILOT'})
    assert session['purpose'] == 'PILOT'
    scan(client, platform, 1, [AP['bssid']])
    clock[0] = 5
    close = f"/sessions/{session['session_id']}/close"
    post(client, close, {'action': 'FINISHED', 'confirm': True, 'purpose': 'NORMAL_CAMPAIGN'}, 422)
    assert post(client, close, {'action': 'FINISHED', 'confirm': True}, 200)['purpose'] == 'PILOT'
    assert details(client, env)['sessions'][0]['purpose'] == 'PILOT'


def test_explicit_selection_isolates_campaign_pilot_and_lab(setup, monkeypatch, tmp_path):
    import json
    from pathlib import Path
    from fastapi import HTTPException
    from etd_local_api.laboratory import Laboratory, JobInput
    from etd_local_api.scientific_export import canonical_json, report_mac
    from research.datasets.pipeline.local_collection import assemble
    from research.training.gates import validate_approval, ScientificGateError

    client, clock, platform, settings = setup
    key = bytes.fromhex('ab'*32)
    monkeypatch.setenv('ETD_DATASET_PSEUDONYM_KEY', key.hex())
    env = environment(client)
    ap = add_ap(client, env)
    exported = {}
    for index, purpose in enumerate(('PILOT', 'NORMAL_CAMPAIGN', 'CONTROLLED_LAB')):
        clock[0] = index * 20
        session = start(client, env, ap, label=purpose, purpose=purpose, target_scans=1)
        scan(client, platform, clock[0]+1, [AP['bssid']])
        clock[0] += 8
        route = f"/sessions/{session['session_id']}"
        post(client, route+'/close', {'action':'FINISHED','confirm':True}, 200)
        receipt = post(client, route+'/export', {'confirm':True})
        path = Path(receipt['file_path'])
        exported[purpose] = path
        report = json.loads(path.with_suffix('.jsonl.quality.json').read_text())
        assert report['session_purpose'] == purpose
        assert report['training_status'] == 'BLOCKED'
        state = next(s['export_state'] for s in details(client, env)['sessions'] if s['session_id']==session['session_id'])
        assert state['experimental_session_digest'] == path.parent.name
        assert state['session_purpose'] == purpose
    root = settings.data_dir/'scientific-exports'
    normal = exported['NORMAL_CAMPAIGN'].parent.name
    pilot = exported['PILOT'].parent.name
    lab = exported['CONTROLLED_LAB'].parent.name
    for selection in (None, [], [normal, normal], [pilot], [lab], [normal, pilot], [normal, lab]):
        with pytest.raises(ValueError):
            assemble(root, tmp_path/'blocked', key, selection)
        assert not (tmp_path/'blocked').exists()
    output = tmp_path/'normal'
    result = assemble(root, output, key, [normal])
    assert result['records'] == 1 and result['dataset_purpose'] == 'NORMAL_CAMPAIGN'
    quality = json.loads((output/'quality.json').read_text())
    assert quality['training_status'] == 'BLOCKED'
    assert quality['sources'][0]['protocol_review']['configuration_unrecorded'] == 1
    assert quality['sources'][0]['protocol_review']['status'] == 'REVIEW_REQUIRED'
    assert quality['sources'][0]['experimental_session_digest'] == normal
    controlled = tmp_path/'controlled'
    result = assemble(root, controlled, key, [lab], purpose='CONTROLLED_LAB')
    assert result['split']['status'] == 'NOT_APPLICABLE_CONTROLLED_LAB'
    assert set(p.name for p in controlled.iterdir()) == {'labeled_records.jsonl','labeled_quality.json','split_status.json'}
    row = json.loads((controlled/'labeled_records.jsonl').read_text())
    assert row['training_approved'] is False and row['normality_label'] == 'unverified'
    assert 'label' not in row
    # The CLI-level normal training gate also rejects a controlled audit, even if renamed.
    manifest = tmp_path/'manifest.json'; manifest.write_text('{}')
    with pytest.raises(ScientificGateError, match='Controlled laboratory'):
        validate_approval(controlled/'labeled_records.jsonl', controlled/'labeled_quality.json', manifest, tmp_path/'absent', 'radio_frequency_v1')
    laboratory = Laboratory(settings.data_dir, True)
    job_id = laboratory.start(JobInput(operation='assemble', session_ids=[lab], dataset_purpose='CONTROLLED_LAB', confirm=True))['id']
    laboratory.worker.join(10)
    assert laboratory.jobs[job_id]['status'] == 'SUCCEEDED'
    with pytest.raises(HTTPException) as exc:
        laboratory.start(JobInput(operation='train', dataset_id=job_id, confirm=True))
    assert exc.value.status_code == 422
    # A correctly authenticated historical export is still readable, but never a campaign selection.
    path = exported['NORMAL_CAMPAIGN']
    report_path = path.with_suffix('.jsonl.quality.json')
    report = json.loads(report_path.read_text())
    report.pop('session_purpose')
    report.pop('report_hmac_sha256')
    report['report_hmac_sha256'] = report_mac(key, report)
    report_path.write_bytes(canonical_json(report)+b'\n')
    states = [s['export_state'] for s in details(client, env)['sessions']]
    assert any(s['status']=='EXPORTED' and s['session_purpose']=='LEGACY_UNCLASSIFIED' for s in states)
    with pytest.raises(ValueError, match='Session purpose incompatible'):
        assemble(root, tmp_path/'legacy', key, [normal])
    # A purpose alteration without authentication is not a way around isolation.
    report['session_purpose'] = 'NORMAL_CAMPAIGN'
    report_path.write_bytes(canonical_json(report)+b'\n')
    with pytest.raises(ValueError, match='Report authentication failed'):
        assemble(root, tmp_path/'tampered-purpose', key, [normal])


def test_r06_pilot_qualification_reads_real_api_export_without_approval(setup, monkeypatch):
    from pathlib import Path
    from research.datasets.pipeline.qualification import qualify_pilot, FILETIME_EPOCH
    client, clock, platform, settings = setup
    key = bytes.fromhex('ab'*32)
    monkeypatch.setenv('ETD_DATASET_PSEUDONYM_KEY', key.hex())
    env = environment(client); ap = add_ap(client, env)
    session = start(client, env, ap, purpose='PILOT')
    for i in range(10):
        second = 120 + i*123
        scan_id = scan(client, platform, second, [AP['bssid']])
        started = int((BASE + timedelta(seconds=second)).timestamp())*10**9 + 100_000_000
        with client.app.state.storage.session() as db:
            obs = db.scalar(select(WifiObservationRow).where(WifiObservationRow.scan_id==scan_id))
            obs.collector_version = '2.0.0-v23'; obs.is_cached = False; obs.quality_flags = []
            obs.raw_metadata = {
                'etd_source_provenance': {'schema_version':1,'git_commit':'a'*40,'working_tree_state':'CLEAN',
                    'captured_at_utc':stamp(-1),'capture_scope':'SCANNER_INITIALIZATION'},
                'etd_acquisition_config': {'source':'PERIODIC','requested_at_utc':stamp(second),
                    'periodic_enabled':True,'configured_interval_seconds':120,'configured_interface_matches':True,
                    'collector_timeout_seconds':15},
                'bss_host_timestamp_100ns': FILETIME_EPOCH + (started+100_000_000)//100,
                'scan_started_unix_ns':started,'scan_read_finished_unix_ns':started+200_000_000,
                'bss_freshness_evidence':'BSS_HOST_TIMESTAMP_IN_SCAN_WINDOW',
            }
            db.commit()
    clock[0] = 1250
    route = f"/sessions/{session['session_id']}"
    post(client, route+'/close', {'action':'FINISHED','confirm':True}, 200)
    receipt = post(client, route+'/export', {'confirm':True})
    path = Path(receipt['file_path'])
    report = qualify_pilot(settings.data_dir/'scientific-exports', path.parent.name, key, 'a'*40)
    assert report['coverage'] == 1
    assert not report['training_approved'] and not report['campaign_authorized']
    # The fixture exercises actual export bytes but never impersonates hardware.
    assert report['failed_checks'] == ([] if platform == 'WINDOWS' else ['windows_single_target_monitor'])
    assert client.get('/api/v1/runtime/status', headers=HEADERS).json()['model_available'] is False
