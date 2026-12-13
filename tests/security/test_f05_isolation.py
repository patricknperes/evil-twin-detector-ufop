"""F05 regression tests; all rows are isolated synthetic fixtures."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
import json

from fastapi.testclient import TestClient
from sqlalchemy import select
from etd_local_api.api import create_app
from etd_local_api.settings import Settings
from etd_local_api.models import LocalScan, ScientificEnvironment, ScientificAccessPoint, ScientificSession, WifiObservationRow, AnalysisResultRow, AlertEventRow, TrustedNetworkReference
from etd_local_api.public_projection import project
from tests.security.test_f01_permissions import grant, KEY, ACTOR, TOKEN, HEADERS


def fixture_client(tmp_path):
    return TestClient(create_app(Settings('127.0.0.1', 58435, TOKEN, tmp_path, KEY, ACTOR)))


def scan_row(ident, stamp, source):
    return LocalScan(scan_id=ident, platform='WINDOWS', interface_id='fixture', requested_at_utc=stamp,
                     finished_at_utc=stamp, status='COMPLETED', source=source)


def test_purge_preserves_active_closed_and_snapshot_records(tmp_path):
    stamp = (datetime.now(timezone.utc) - timedelta(days=200)).isoformat()
    with fixture_client(tmp_path) as client:
        storage = client.app.state.storage
        ordinary, periodic, snapshot = [str(uuid4()) for _ in range(3)]
        env, ap, session = [str(uuid4()) for _ in range(3)]
        with storage.session() as db:
            db.add_all([scan_row(ordinary, stamp, 'MANUAL'), scan_row(periodic, stamp, 'PERIODIC'), scan_row(snapshot, stamp, 'MANUAL')])
            db.add(ScientificEnvironment(environment_id=env, code='F05', description='fixture', created_at_utc=stamp)); db.flush()
            db.add(ScientificAccessPoint(ap_id=ap, environment_id=env, label='fixture', ssid='fixture', bssid='02:00:00:00:00:01', authorization_note='fixture', created_at_utc=stamp)); db.flush()
            db.add(ScientificSession(session_id=session, ap_id=ap, label='fixture', condition='fixture', platform='WINDOWS', interface_id='fixture', target_scans=1, planned_interval_seconds=120, started_at_utc=stamp, status='ACTIVE')); db.commit()
        # Verify active-session protection before closing. The ordinary manual
        # records are deliberately not purged in this call: make them recent.
        with storage.session() as db:
            recent = datetime.now(timezone.utc).isoformat()
            for ident in (ordinary, snapshot): db.get(LocalScan, ident).requested_at_utc = recent
            db.commit()
        assert client.post('/api/v1/ui/history/purge', headers=HEADERS, json={'confirm':True}).json()['deleted_scans'] == 0
        # Closed snapshot IDs must also survive, even if an unexpected source was recorded.
        with storage.session() as db:
            row = db.get(ScientificSession, session); row.status='FINISHED'; row.ended_at_utc=stamp; row.snapshot={'scan_ids':[snapshot]}
            for ident in (ordinary, snapshot): db.get(LocalScan, ident).requested_at_utc = stamp
            db.commit()
        response = client.post('/api/v1/ui/history/purge', headers=HEADERS, json={'confirm':True})
        assert response.status_code == 200, response.text
        assert response.json()['deleted_scans'] == 1
        with storage.session() as db:
            assert set(db.scalars(select(LocalScan.scan_id))) == {periodic,snapshot}
            assert db.get(ScientificSession, session).snapshot == {'scan_ids':[snapshot]}
        assert client.post('/api/v1/ui/history/purge', headers=HEADERS, json={'confirm':True}).json()['deleted_scans'] == 0


def test_operational_api_redacts_and_admin_grant_restores(tmp_path):
    stamp = datetime.now(timezone.utc).isoformat()
    sid, oid, aid, rid, alert = [str(uuid4()) for _ in range(5)]
    with fixture_client(tmp_path) as client:
        with client.app.state.storage.session() as db:
            db.add(scan_row(sid,stamp,'MANUAL')); db.flush()
            db.add(WifiObservationRow(observation_id=oid, scan_id=sid, captured_at_utc=stamp, platform='WINDOWS', collector_version='private-version', interface_id='fixture', ssid='fixture', bssid='02:00:00:00:00:01', signal_dbm=-50, channel=6, frequency_mhz=2437, security_protocol='WPA2', authentication_type='PSK', cipher='CCMP', is_connected=False, is_cached=False, raw_metadata={'private':'secret-fixture'}, availability_flags={}, quality_flags=['private-quality'])); db.flush()
            db.add(TrustedNetworkReference(reference_id=rid, version='v1', context_id='fixture', ssid='fixture', allowed_bssids=['02:00:00:00:00:01'], expected_security=['WPA2'], approved_by='fixture', approved_at_utc=stamp, frozen=True)); db.flush()
            db.add(AnalysisResultRow(analysis_id=aid, observation_id=oid, reference_id=rid, analyzed_at_utc=stamp, origin='LIVE_SCAN', status='SUSPEITA', eligibility='ELIGIBLE', anomaly_score=.9, threshold=.3, model_id='secret-model', model_version='secret-version', artifact_sha256='a'*64, feature_values={'secret-feature':1}, evidence_codes=['BSSID_NOT_IN_APPROVED_REFERENCE','secret-evidence'], explanation='secret-explanation', processing_ms=3)); db.flush()
            db.add(AlertEventRow(alert_id=alert, analysis_id=aid, observation_id=oid, dedup_key='b'*64, created_at_utc=stamp, state='NEW', model_version='secret-version', reference_id=rid, evidence_codes=['BSSID_NOT_IN_APPROVED_REFERENCE','secret-evidence'])); db.commit()
        for route in [f'/api/v1/analyses/{aid}', '/api/v1/analyses', '/api/v1/ui/analyses', '/api/v1/networks', f'/api/v1/networks/{oid}', '/api/v1/ui/networks', f'/api/v1/ui/networks/{oid}', '/api/v1/observability/alerts', f'/api/v1/observability/evidence/{aid}']:
            public = client.get(route, headers=HEADERS)
            assert public.status_code == 200, public.text
            assert 'secret-' not in public.text and rid not in public.text and 'private-quality' not in public.text and 'private-version' not in public.text
            admin = client.get(route, headers=grant('GET', route))
            assert admin.status_code == 200
            assert 'secret-' in admin.text or 'private-version' in admin.text
        route = f'/api/v1/analyses/{aid}'
        public = client.get(route, headers=HEADERS).json()
        assert public['status']=='SUSPEITA' and public['anomaly_score'] is None and public['threshold'] is None
        assert public['evidence_codes']==['BSSID_NOT_IN_APPROVED_REFERENCE']
        assert client.get(route,headers={**HEADERS,'x-etd-admin-grant':'bad'}).status_code==403
        assert client.post('/api/v1/internal/scans',headers=HEADERS,json={}).status_code==403
        result = client.post(f'/api/v1/observability/alerts/{alert}/state?state=ACKNOWLEDGED', headers=HEADERS, json={})
        assert result.status_code==200 and result.json()['reference_id'] is None


def test_production_inventory_tamper_and_extra_files(tmp_path):
    from etd_local_api.production_model import FILES, digest, verify_bundle
    import pytest
    for name in FILES:
        (tmp_path/name).write_text(name)
    inventory=tmp_path/'inventory.json'
    inventory.write_text(json.dumps({n:digest(tmp_path/n) for n in FILES}))
    anchor=digest(inventory)
    assert verify_bundle(tmp_path,anchor)==digest(tmp_path/'model_manifest.json')
    (tmp_path/'model.joblib').write_text('tampered')
    with pytest.raises(ValueError): verify_bundle(tmp_path,anchor)
    inventory.write_text(json.dumps({n:digest(tmp_path/n) for n in FILES}))
    with pytest.raises(ValueError): verify_bundle(tmp_path,anchor)
    (tmp_path/'unexpected.csv').write_text('fixture')
    with pytest.raises(ValueError): verify_bundle(tmp_path,digest(inventory))


def test_public_model_projection_keeps_availability():
    assert project({'available':True,'artifact_sha256':'secret','threshold':1,'model_version':'secret','reason_code':None})['threshold'] is None
