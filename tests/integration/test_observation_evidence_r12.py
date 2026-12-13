"""Read-only evidence aggregation with synthetic data; never touches the real model."""
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4
from sqlalchemy import func, select
from evil_twin_contracts.models import TrustedReference
from etd_local_api.models import AnalysisResultRow, ExperimentalResultRow
from etd_local_api.repositories import ObservationRepository, ReferenceRepository
from tests.integration.test_candidate_monitor_r11 import client
from tests.integration.test_experimental_api_r07 import BASE, HEADERS, seed_observation

PATH = BASE + '/evidence'
ACTOR = '11111111-1111-4111-8111-111111111111'


def test_read_only_reference_and_candidate_remain_independent(client):
    c = client
    match = seed_observation(c)
    cached = seed_observation(c, cached=True)
    pending = seed_observation(c, status='RUNNING')
    with c.app.state.storage.session() as db:
        obs = ObservationRepository(db).get(UUID(match))
        ref = TrustedReference(reference_id=uuid4(), version='fixture', context_id='WINDOWS:fixture',
            ssid=obs.ssid, allowed_bssids=[obs.bssid], expected_security=['WPA2'], approved_by=ACTOR,
            approved_at_utc=datetime.now(timezone.utc)-timedelta(minutes=1), frozen=True)
        ReferenceRepository(db).approve_local(ref, ACTOR)
        other = obs.model_copy(update={'observation_id':uuid4(),'bssid':'02:00:00:00:00:02'})
        ObservationRepository(db).add_many(obs.scan_id,[other])
    ids = [match, str(other.observation_id), cached, pending]
    def read():
        r = c.post(PATH, headers=HEADERS, json={'observation_ids':ids})
        assert r.status_code == 200, r.text
        rows = r.json()['items']
        assert [row['observation_id'] for row in rows] == ids
        return rows
    rows = read()
    assert [x['reference']['status'] if x['reference'] else None for x in rows] == ['MATCH','DIFFERENT','INSUFFICIENT_CONTEXT',None]
    assert all(x['candidate'] is None for x in rows)
    assert c.post(BASE+'/load', headers=HEADERS, json={}).status_code == 200
    assert c.post(BASE+'/analyze',headers=HEADERS,json={'observation_id':match}).status_code==200
    assert c.post(BASE+'/analyze',headers=HEADERS,json={'observation_id':cached}).status_code==200
    assert c.post(BASE+'/unload',headers=HEADERS,json={}).status_code==200
    rows = read()
    assert rows[0]['candidate']['analysis']['version']=='0.2.0-candidate'
    assert rows[0]['candidate']['analysis']['eligibility']=='ELIGIBLE'
    assert rows[1]['candidate'] is None
    assert rows[2]['candidate']['analysis']['eligibility']=='INSUFFICIENT_CONTEXT'
    assert rows[3]['candidate'] is None
    previous = rows[0]['candidate']
    assert c.post(f'/api/v1/references/{ref.reference_id}/revoke',headers=HEADERS,json={'confirmation':'REVOKE_REFERENCE'}).status_code==200
    rows = read()
    assert rows[0]['reference']['status']=='NO_REFERENCE'
    assert rows[0]['candidate']==previous
    with c.app.state.storage.session() as db:
        assert db.scalar(select(func.count()).select_from(ExperimentalResultRow))==2
        assert db.scalar(select(func.count()).select_from(AnalysisResultRow))==0
    assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['total']==0


def test_evidence_validates_request_and_requires_admin(client,monkeypatch):
    c=client
    observation=seed_observation(c)
    for ids in ([],[observation,observation],[str(uuid4()) for _ in range(21)],['invalid']):
        assert c.post(PATH,headers=HEADERS,json={'observation_ids':ids}).status_code==422
    assert c.post(PATH,headers=HEADERS,json={'observation_ids':[str(uuid4())]}).status_code==404
    monkeypatch.setenv('ETD_APP_ENV','production')
    assert c.post(PATH,headers=HEADERS,json={'observation_ids':[observation]}).status_code==403
    monkeypatch.delenv('ETD_APP_ENV')
    c.event_hooks['request'].clear()
    assert c.post(PATH,json={'observation_ids':[observation]}).status_code==401
    assert c.post(PATH,headers=HEADERS,json={'observation_ids':[observation]}).status_code==403
