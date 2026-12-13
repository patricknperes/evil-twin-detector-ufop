"""Synthetic functional fixtures only: no actual attacks, model or sealed data."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from sqlalchemy import select, func
from evil_twin_contracts.models import WifiObservation, ScanSession, TrustedReference
from etd_local_api.models import AnalysisResultRow, ExperimentalResultRow
from etd_local_api.repositories import ScanRepository, ObservationRepository, ReferenceRepository
from tests.integration.test_candidate_monitor_r11 import client
from tests.integration.test_experimental_api_r07 import BASE, HEADERS

NOW=datetime(2026,12,5,12,tzinfo=timezone.utc)
MAC='02:00:00:00:00:01'
PEER='02:00:00:00:00:02'
ACTOR='11111111-1111-4111-8111-111111111111'


def seed(c, at, *, iface='fixture', status='COMPLETED', peer=False, peer_open=False, signal=-60, extra=None, peer_cached=False):
    scan=ScanSession(scan_id=uuid4(),platform='WINDOWS',interface_id=iface,requested_at_utc=at,
                     finished_at_utc=at+timedelta(seconds=10),status=status,source='MANUAL',error_code=None,duration_ms=10000)
    obs=WifiObservation(observation_id=uuid4(),scan_id=scan.scan_id,captured_at_utc=at+timedelta(seconds=5),platform='WINDOWS',collector_version='fixture',interface_id=iface,ssid='Fixture',bssid=MAC,signal_dbm=signal,channel=6,frequency_mhz=2437,security_protocol='WPA2',authentication_type='PSK',cipher='CCMP',is_connected=False,is_cached=False,raw_metadata={'beacon_interval_tu':100})
    if extra: obs=obs.model_copy(update=extra)
    rows=[obs]
    if peer:
        settings={'security_protocol':'OPEN','authentication_type':'OPEN','cipher':'NONE'} if peer_open else {}
        rows.append(obs.model_copy(update={'observation_id':uuid4(),'bssid':PEER,'is_cached':peer_cached,**settings}))
    with c.app.state.storage.session() as db:
        ScanRepository(db).create(scan); ObservationRepository(db).add_many(scan.scan_id,rows)
    return obs


def context(c,o):
    r=c.get(f'/api/v1/ui/networks/{o.observation_id}',headers=HEADERS)
    assert r.status_code==200,r.text
    return r.json()['correlation']


def test_full_scan_context_independent_of_pagination_and_filters(client):
    o=seed(client,NOW,peer=True,peer_open=True)
    r=client.get(f'/api/v1/ui/networks?scan_id={o.scan_id}&limit=1&security=WPA2',headers=HEADERS)
    assert r.status_code==200,r.text
    ev=r.json()['items'][0]['correlation']
    assert ev['quality']=='COMPARABLE' and ev['scope_complete']
    assert ev['peer_bssids']==ev['peer_config_conflicts']==ev['peer_conflict_scans']==1
    assert context(client,o)['peer_bssids']==1


def test_same_config_multiple_aps_and_cached_not_attack(client):
    o=seed(client,NOW,peer=True)
    ev=context(client,o)
    assert ev['peer_bssids']==1 and ev['peer_config_conflicts']==0
    o=seed(client,NOW+timedelta(minutes=3),peer=True,peer_open=True,peer_cached=True)
    ev=context(client,o)
    assert ev['peer_bssids']==ev['peer_config_conflicts']==0


def test_history_window_dedup_future_interface_and_robust_rssi(client):
    for i,v in enumerate([-62,-60,-58,-60,-60]):
        seed(client,NOW-timedelta(minutes=20-i*3),peer=True,peer_open=True,signal=v)
    seed(client,NOW-timedelta(days=2),peer=True,peer_open=True)
    seed(client,NOW-timedelta(minutes=2),iface='other',peer=True,peer_open=True)
    seed(client,NOW-timedelta(minutes=1),status='FAILED')
    o=seed(client,NOW,peer=True,peer_open=True,signal=-45)
    seed(client,NOW+timedelta(minutes=3),peer=True,peer_open=True)
    ev=context(client,o)
    assert ev['prior_scans']==ev['comparable_ap_scans']==ev['rssi_samples']==5
    assert ev['peer_conflict_scans']==6
    assert ev['rssi_median_dbm']==-60 and ev['rssi_mad_db']==0 and ev['rssi_deviation_db']==15


def test_profile_changes_and_missing_metadata(client):
    meta={'beacon_interval_tu':100,'r13_radio_signature':{'schema':'r13-radio-v1','digest':'a'*64,'pmf':'CAPABLE'}}
    seed(client,NOW-timedelta(minutes=5),extra={'raw_metadata':meta})
    o=seed(client,NOW,extra={'raw_metadata':{'beacon_interval_tu':200,'r13_radio_signature':{'schema':'r13-radio-v1','digest':'b'*64,'pmf':'REQUIRED'}}})
    ev=context(client,o)
    assert set(ev['historical_changes'])=={'BEACON_INTERVAL','PMF','TECHNICAL_PROFILE'}
    assert ev['technical_comparison']=='DIFFERENT' and ev['pmf']=='REQUIRED'
    assert ev['rssi_median_dbm'] is None
    o=seed(client,NOW+timedelta(minutes=3),extra={'raw_metadata':{}})
    ev=context(client,o)
    assert ev['technical_comparison']=='UNAVAILABLE' and ev['pmf']=='UNAVAILABLE'


def test_bad_quality_and_incomplete_scans_fail_closed(client):
    for kwargs in ({'extra':{'is_cached':True}},{'extra':{'quality_flags':['fixture']}},{'status':'RUNNING'}):
        o=seed(client,NOW,peer=True,peer_open=True,**kwargs)
        ev=context(client,o)
        assert ev['quality']=='INSUFFICIENT' and ev['peer_conflict_scans']==0


def test_private_reference_history_and_no_writes(client):
    old=seed(client,NOW-timedelta(minutes=6)); seed(client,NOW-timedelta(minutes=4)); o=seed(client,NOW)
    ref=TrustedReference(reference_id=uuid4(),version='private-revision',context_id='WINDOWS:fixture',ssid='Fixture',allowed_bssids=[PEER],expected_security=['WPA2'],approved_by=ACTOR,approved_at_utc=NOW-timedelta(minutes=10),frozen=True)
    with client.app.state.storage.session() as db: ReferenceRepository(db).approve_local(ref,ACTOR)
    endpoint=BASE+'/evidence'
    response=client.post(endpoint,headers=HEADERS,json={'observation_ids':[str(o.observation_id)]})
    assert response.status_code==200,response.text
    item=response.json()['items'][0]
    assert item['reference']['status']=='DIFFERENT'
    assert item['reference_persistence']=={'prior_comparable':2,'prior_divergent':2,'complete':True}
    assert item['candidate'] is None and item['observed_configuration']['cipher']=='CCMP'
    client.event_hooks['request'].clear()
    response=client.get(f'/api/v1/ui/networks/{o.observation_id}',headers=HEADERS)
    assert response.status_code==200,response.text
    assert 'private-revision' not in response.text and 'reference_persistence' not in response.text and 'candidate' not in response.text
    assert client.post(endpoint,headers=HEADERS,json={'observation_ids':[str(o.observation_id)]}).status_code==403
    with client.app.state.storage.session() as db:
        assert db.scalar(select(func.count()).select_from(AnalysisResultRow))==0
        assert db.scalar(select(func.count()).select_from(ExperimentalResultRow))==0


def test_history_limit_and_prior_only(client):
    for i in range(14): seed(client,NOW-timedelta(minutes=2*(i+1)),signal=-60-i)
    o=seed(client,NOW)
    ev=context(client,o)
    assert ev['prior_scans']==ev['comparable_ap_scans']==ev['rssi_samples']==12
    assert ev['rssi_median_dbm']==-65.5


def test_reference_revoked_and_preapproval_excluded(client):
    seed(client,NOW-timedelta(minutes=12))
    seed(client,NOW-timedelta(minutes=4))
    o=seed(client,NOW)
    ref=TrustedReference(reference_id=uuid4(),version='fixture',context_id='WINDOWS:fixture',ssid='Fixture',allowed_bssids=[PEER],expected_security=['WPA2'],approved_by=ACTOR,approved_at_utc=NOW-timedelta(minutes=8),frozen=True)
    with client.app.state.storage.session() as db: ReferenceRepository(db).approve_local(ref,ACTOR)
    def read():
        r=client.post(BASE+'/evidence',headers=HEADERS,json={'observation_ids':[str(o.observation_id)]})
        assert r.status_code==200,r.text
        return r.json()['items'][0]
    assert read()['reference_persistence']['prior_divergent']==1
    assert client.post(f'/api/v1/references/{ref.reference_id}/revoke',headers=HEADERS,json={'confirmation':'REVOKE_REFERENCE'}).status_code==200
    item=read(); assert item['reference']['status']=='NO_REFERENCE' and item['reference_persistence'] is None


def test_ambiguous_peer_does_not_create_configuration_conflict(client):
    o=seed(client,NOW,peer=True,peer_open=True)
    with client.app.state.storage.session() as db:
        ObservationRepository(db).add_many(o.scan_id,[o.model_copy(update={'observation_id':uuid4(),'bssid':PEER,'frequency_mhz':5280,'channel':56})])
    ev=context(client,o)
    assert ev['peer_bssids']==1 and ev['peer_config_conflicts']==0


def test_context_cap_fails_closed(client,monkeypatch):
    from etd_local_api import correlation
    monkeypatch.setattr(correlation,'MAX_ROWS',1)
    o=seed(client,NOW,peer=True,peer_open=True)
    ev=context(client,o)
    assert ev['quality']=='INSUFFICIENT' and not ev['scope_complete']
