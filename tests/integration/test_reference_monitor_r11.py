"""R11.05.01: synthetic scans, no live radio, model or protected dataset."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import func, select
from evil_twin_contracts.models import ScanSession, TrustedReference, WifiObservation
from etd_local_api.models import AnalysisResultRow, ExperimentalResultRow
from etd_local_api.repositories import ObservationRepository, ReferenceRepository, ScanRepository
from etd_local_api.settings import Settings

TOKEN = 'x' * 48
HEADERS = {'x-etd-runtime-key': TOKEN}
ACTOR = '11111111-1111-4111-8111-111111111111'
PATH = '/api/v1/references/monitor/latest'


def test_monitor_latest_new_scan_and_live_reference(tmp_path, signed_admin_client):
    with signed_admin_client(Settings('127.0.0.1',58435,TOKEN,tmp_path)) as client:
        now = datetime.now(timezone.utc)
        after = now-timedelta(minutes=1)
        def add_scan(db, requested, *, adapter='fixture', status='COMPLETED', source='PERIODIC', rows=()):
            scan = ScanSession(scan_id=uuid4(), platform='WINDOWS', interface_id=adapter,
                requested_at_utc=requested, finished_at_utc=requested+timedelta(seconds=1),
                status=status, source=source, error_code=None, duration_ms=1000)
            ScanRepository(db).create(scan)
            obs = [WifiObservation(observation_id=uuid4(), scan_id=scan.scan_id,
                captured_at_utc=scan.finished_at_utc, platform='WINDOWS', interface_id=adapter,
                collector_version='fixture', ssid=ssid, bssid=bssid, signal_dbm=-52,
                channel=56, frequency_mhz=5280, security_protocol='WPA2', authentication_type='PSK',
                cipher='CCMP', is_connected=False, is_cached=cached) for ssid,bssid,cached in rows]
            ObservationRepository(db).add_many(scan.scan_id, obs)
            return scan
        with client.app.state.storage.session() as db:
            add_scan(db,after-timedelta(minutes=1))
        params = {'interface_id':'fixture','after':after.isoformat()}
        assert client.get(PATH,params=params,headers=HEADERS).json() is None
        with client.app.state.storage.session() as db:
            ref = TrustedReference(reference_id=uuid4(), version='fixture', context_id='WINDOWS:fixture',
                ssid='known', allowed_bssids=['02:00:00:00:00:01'], expected_security=['WPA2'],
                approved_by=ACTOR, approved_at_utc=after-timedelta(seconds=10), frozen=True)
            ReferenceRepository(db).approve_local(ref,ACTOR)
            scan = add_scan(db,now-timedelta(seconds=20),rows=[
                ('known','02:00:00:00:00:01',False),('known','02:00:00:00:00:02',False),
                ('unknown','02:00:00:00:00:03',False),('known','02:00:00:00:00:01',True)])
            add_scan(db,now-timedelta(seconds=10),adapter='other')
            add_scan(db,now-timedelta(seconds=5),status='FAILED')
        response = client.get(PATH,params=params,headers=HEADERS)
        assert response.status_code == 200, response.text
        result = response.json()
        assert result['scan_id'] == str(scan.scan_id)
        assert result['source'] == 'PERIODIC'
        assert result['total'] == 4
        assert result['counts'] == dict(MATCH=1, DIFFERENT=1, NO_REFERENCE=1, INSUFFICIENT_CONTEXT=1)
        assert len(result['divergences']) == 1
        assert result['divergences'][0]['reference_id'] == str(ref.reference_id)
        explicit = client.get(f'/api/v1/references/monitor/scans/{scan.scan_id}',headers=HEADERS)
        assert explicit.status_code == 200 and explicit.json()['counts']==result['counts']
        assert client.get(f'/api/v1/references/monitor/scans/{uuid4()}',headers=HEADERS).status_code==404
        assert '02:00:00:00:00:' not in response.text
        assert client.post(f'/api/v1/references/{ref.reference_id}/revoke',headers=HEADERS,
            json={'confirmation':'REVOKE_REFERENCE'}).status_code==200
        assert client.get(PATH,params=params,headers=HEADERS).json()['counts'] == dict(
            MATCH=0, DIFFERENT=0, NO_REFERENCE=4, INSUFFICIENT_CONTEXT=0)
        assert client.get(PATH,params={**params,'after':'2026-12-05T12:00:00'},headers=HEADERS).status_code==422
        with client.app.state.storage.session() as db:
            assert db.scalar(select(func.count()).select_from(AnalysisResultRow))==0
            assert db.scalar(select(func.count()).select_from(ExperimentalResultRow))==0
            newer = add_scan(db,now,source='MANUAL')
        empty = client.get(PATH,params=params,headers=HEADERS).json()
        assert empty['scan_id']==str(newer.scan_id) and empty['source']=='MANUAL' and empty['total']==0
        client.event_hooks['request'].clear()
        assert client.get(PATH,params=params).status_code==401
        assert client.get(PATH,params=params,headers=HEADERS).status_code==403
        assert client.get(f'/api/v1/references/monitor/scans/{scan.scan_id}',headers=HEADERS).status_code==403


def test_monitor_counts_all_pages_and_bounds_details(tmp_path, signed_admin_client):
    with signed_admin_client(Settings('127.0.0.1',58435,TOKEN,tmp_path)) as client:
        now = datetime.now(timezone.utc)
        scan = ScanSession(scan_id=uuid4(), platform='WINDOWS', interface_id='fixture',
            requested_at_utc=now-timedelta(seconds=2), finished_at_utc=now,
            status='COMPLETED', source='PERIODIC', error_code=None, duration_ms=2000)
        ref = TrustedReference(reference_id=uuid4(), version='fixture', context_id='WINDOWS:fixture',
            ssid='known', allowed_bssids=['02:00:00:00:00:01'], expected_security=['WPA2'],
            approved_by=ACTOR, approved_at_utc=now-timedelta(minutes=1), frozen=True)
        with client.app.state.storage.session() as db:
            ScanRepository(db).create(scan)
            ReferenceRepository(db).approve_local(ref,ACTOR)
            ObservationRepository(db).add_many(scan.scan_id,[WifiObservation(observation_id=uuid4(),
                scan_id=scan.scan_id, captured_at_utc=now, platform='WINDOWS', interface_id='fixture',
                collector_version='fixture', ssid='known', bssid='02:00:00:00:00:02', signal_dbm=-50,
                channel=56, frequency_mhz=5280, security_protocol='WPA2', authentication_type='PSK',
                cipher='CCMP', is_connected=False, is_cached=False) for _ in range(105)])
        response = client.get(PATH,params={'interface_id':'fixture','after':(now-timedelta(minutes=1)).isoformat()},headers=HEADERS)
        assert response.status_code==200,response.text
        result=response.json()
        assert result['total']==105 and result['counts']['DIFFERENT']==105 and len(result['divergences'])==20
