"""Artificial fixtures; no real model or protected scientific records accessed."""
from dataclasses import replace
from uuid import UUID, uuid4
import pytest
from sqlalchemy import func, select
from etd_local_api import experimental_candidate
from etd_local_api.models import ExperimentalResultRow, AnalysisResultRow
from etd_local_api.repositories import ObservationRepository
from etd_local_api.settings import Settings
from tests.integration.test_candidate_monitor_r11 import client
from tests.integration.test_experimental_api_r07 import BASE, HEADERS, seed_observation, synthetic_model

PATH=BASE+'/evaluate-page'
CONFIRM='AUTHORIZED_EXPERIMENTAL_PAGE'

def read(c, ids):
    r=c.post(BASE+'/evidence',headers=HEADERS,json={'observation_ids':ids})
    assert r.status_code==200,r.text
    return r.json()['items']

def run(c, ids):
    r=c.post(PATH,headers=HEADERS,json={'observation_ids':ids,'confirmation':CONFIRM})
    assert r.status_code==200,r.text
    return r.json()['items']

def test_startup_and_page_inference_reasons_and_dedup(client):
    c=client
    assert c.get(BASE+'/status',headers=HEADERS).json()['available'] is True
    match=seed_observation(c); cached=seed_observation(c,cached=True); pending=seed_observation(c,status='RUNNING')
    with c.app.state.storage.session() as db:
        o=ObservationRepository(db).get(UUID(match))
        other=o.model_copy(update={'observation_id':uuid4(),'bssid':'02:00:00:00:00:02'})
        ObservationRepository(db).add_many(o.scan_id,[other])
    ids=[match,cached,pending,str(other.observation_id)]
    before=read(c,ids)
    assert [r['candidate_state'] for r in before]==['NOT_ANALYZED','NOT_ANALYZED','SCAN_NOT_COMPLETED','NOT_AUTHORIZED']
    assert all(r['candidate'] is None for r in before)
    first=run(c,ids)
    assert [r['candidate_state'] for r in first]==['SCORED','INELIGIBLE','SCAN_NOT_COMPLETED','NOT_AUTHORIZED']
    assert first[0]['candidate']['analysis']['results']['one_class_svm']['state'] in ('NO_ALERT','ANOMALY_INDICATION')
    assert first[1]['candidate']['analysis']['results']=={}
    assert first[2]['candidate'] is None and first[3]['candidate'] is None
    second=run(c,ids)
    assert [r['candidate'] for r in second]==[r['candidate'] for r in first]
    with c.app.state.storage.session() as db:
        assert db.scalar(select(func.count()).select_from(ExperimentalResultRow))==2
        assert db.scalar(select(func.count()).select_from(AnalysisResultRow))==0
    assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['total']==0
    assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json()=={'available':False,'automatic':False,'shared':False}
    assert c.get('/api/v1/ui/networks',headers=HEADERS).status_code==200
    assert 'candidate_state' not in c.get('/api/v1/ui/networks',headers=HEADERS).text


def test_unload_and_invalid_requests_no_write(client):
    c=client; obs=seed_observation(c)
    assert c.post(BASE+'/unload',headers=HEADERS).status_code==200
    assert run(c,[obs])[0]['candidate_state']=='NOT_LOADED'
    assert c.post(BASE+'/load',headers=HEADERS).status_code==200
    assert c.post(PATH,headers=HEADERS,json={'observation_ids':[obs]}).status_code==422
    for ids in ([],[obs,obs],[str(uuid4()) for _ in range(21)]):
        assert c.post(PATH,headers=HEADERS,json={'observation_ids':ids,'confirmation':CONFIRM}).status_code==422
    assert c.post(PATH,headers=HEADERS,json={'observation_ids':[obs,str(uuid4())],'confirmation':CONFIRM}).status_code==404
    assert read(c,[obs])[0]['candidate_state']=='NOT_ANALYZED'
    assert c.post(BASE+'/evidence',headers=HEADERS,json={'observation_ids':[obs],'confirmation':CONFIRM}).status_code==422
    assert read(c,[obs])[0]['candidate_state']=='NOT_ANALYZED'


def test_page_grants_and_production_gate(client,monkeypatch):
    c=client; obs=seed_observation(c); body={'observation_ids':[obs],'confirmation':CONFIRM}
    monkeypatch.setenv('ETD_APP_ENV','production')
    assert c.post(PATH,headers=HEADERS,json=body).status_code==403
    monkeypatch.delenv('ETD_APP_ENV')
    c.event_hooks['request'].clear()
    assert c.post(PATH,json=body).status_code==401
    assert c.post(PATH,headers=HEADERS,json=body).status_code==403
    with c.app.state.storage.session() as db:
        assert db.scalar(select(func.count()).select_from(ExperimentalResultRow))==0


def test_failed_startup_does_not_block_operational_service(tmp_path,monkeypatch,signed_admin_client):
    monkeypatch.setenv('ETD_R10_CANDIDATE_MODEL',str(tmp_path/'candidate'))
    def fail(_):
        raise experimental_candidate.ExperimentalModelError('EXPERIMENTAL_ARTIFACT_DIGEST_MISMATCH')
    monkeypatch.setattr(experimental_candidate,'load_candidate',fail)
    settings=Settings('127.0.0.1',58435,HEADERS['x-etd-runtime-key'],tmp_path/'data',laboratory_enabled=True)
    with signed_admin_client(settings) as c:
        assert c.get('/health',headers=HEADERS).status_code==200
        assert c.get(BASE+'/status',headers=HEADERS).json()['available'] is False
        obs=seed_observation(c)
        assert run(c,[obs])[0]['candidate_state']=='NOT_LOADED'


def test_no_startup_load_in_production(tmp_path,monkeypatch,signed_admin_client):
    monkeypatch.setenv('ETD_APP_ENV','production')
    monkeypatch.setenv('ETD_R10_CANDIDATE_MODEL',str(tmp_path/'candidate'))
    calls=[]
    monkeypatch.setattr(experimental_candidate,'load_candidate',lambda p:calls.append(p))
    settings=Settings('127.0.0.1',58435,HEADERS['x-etd-runtime-key'],tmp_path/'data',laboratory_enabled=True)
    with signed_admin_client(settings) as c:
        assert not calls and c.app.state.experimental_model is None
        assert c.get(BASE+'/status',headers=HEADERS).status_code==403
