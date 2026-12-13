"""Read-only administrative comparison on synthetic completed scans."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from sqlalchemy import select, func
from etd_local_api.settings import Settings
from etd_local_api.models import ExperimentalResultRow, AnalysisResultRow
from etd_local_api.repositories import ScanRepository, ObservationRepository, ReferenceRepository
from evil_twin_contracts.models import WifiObservation, TrustedReference, ScanSession

TOKEN='x'*48
HEADERS={'x-etd-runtime-key':TOKEN}
BASE='/api/v1/references/observations'
ACTOR='11111111-1111-4111-8111-111111111111'


def test_context_live_revision_and_no_writes(tmp_path, signed_admin_client):
    with signed_admin_client(Settings('127.0.0.1',58435,TOKEN,tmp_path)) as client:
        now=datetime.now(timezone.utc)
        scan=ScanSession(scan_id=uuid4(),platform='WINDOWS',interface_id='fixture',
            requested_at_utc=now-timedelta(seconds=1),finished_at_utc=now,status='COMPLETED',
            source='MANUAL',error_code=None,duration_ms=1000)
        obs=WifiObservation(observation_id=uuid4(),scan_id=scan.scan_id,
            captured_at_utc=now,platform='WINDOWS',interface_id='fixture',collector_version='fixture',
            ssid='fixture',bssid='02:00:00:00:00:01',signal_dbm=-52,channel=56,frequency_mhz=5280,
            security_protocol='WPA2',authentication_type='PSK',cipher='CCMP',is_connected=True,is_cached=False)
        ref=TrustedReference(reference_id=uuid4(),version='fixture',context_id='WINDOWS:fixture',
            ssid=obs.ssid,allowed_bssids=[obs.bssid],expected_security=['WPA2'],
            approved_by=ACTOR,approved_at_utc=now-timedelta(minutes=1),frozen=True)
        with client.app.state.storage.session() as db:
            ScanRepository(db).create(scan)
            ObservationRepository(db).add_many(scan.scan_id,[obs])
            ReferenceRepository(db).approve_local(ref,ACTOR)
        path=f'{BASE}/{obs.observation_id}/compare'
        result=client.get(path,headers=HEADERS)
        assert result.status_code==200, result.text
        assert result.json()['status']=='MATCH'
        assert result.json()['reference_id']==str(ref.reference_id)
        assert client.get(f'{BASE}/{uuid4()}/compare',headers=HEADERS).status_code==404
        assert client.post(f'/api/v1/references/{ref.reference_id}/revoke',headers=HEADERS,json={'confirmation':'REVOKE_REFERENCE'}).status_code==200
        assert client.get(path,headers=HEADERS).json()['status']=='NO_REFERENCE'
        with client.app.state.storage.session() as db:
            assert db.scalar(select(func.count()).select_from(ExperimentalResultRow))==0
            assert db.scalar(select(func.count()).select_from(AnalysisResultRow))==0
        client.event_hooks['request'].clear()
        assert client.get(path).status_code==401
        assert client.get(path,headers=HEADERS).status_code==403
