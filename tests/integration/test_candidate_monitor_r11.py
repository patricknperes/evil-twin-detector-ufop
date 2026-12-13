"""R11.05.02: synthetic data only; no frozen scientific inputs are accessed."""
from dataclasses import replace
from datetime import datetime, timezone, timedelta
from uuid import UUID, uuid4
import pytest
from etd_local_api import experimental_candidate, candidate_monitor
from etd_local_api.models import LocalScan, ExperimentalResultRow, ScientificAccessPoint
from etd_local_api.repositories import ObservationRepository
from etd_local_api.settings import Settings
from tests.integration.test_experimental_api_r07 import BASE, HEADERS, seed_observation, synthetic_model
from sqlalchemy import delete

ROOT = BASE + '/candidate-monitor'
START = {'interface_id':'fixture', 'confirmation':'AUTHORIZED_EXPERIMENTAL_PERIODIC'}

@pytest.fixture
def client(tmp_path, monkeypatch, signed_admin_client):
    model = synthetic_model()
    candidate = replace(model,version=experimental_candidate.VERSION,
        estimators={'one_class_svm':model.estimators['one_class_svm']},
        thresholds={'one_class_svm':model.thresholds['one_class_svm']})
    monkeypatch.setenv('ETD_R10_CANDIDATE_MODEL',str(tmp_path/'candidate'))
    monkeypatch.setattr(experimental_candidate,'load_candidate',lambda _:candidate)
    settings=Settings('127.0.0.1',58435,HEADERS['x-etd-runtime-key'],tmp_path/'data',laboratory_enabled=True)
    with signed_admin_client(settings) as c:
        yield c


def begin(c):
    assert c.post(BASE+'/load',headers=HEADERS).status_code == 200
    r = c.post(ROOT+'/start',headers=HEADERS,json=START)
    assert r.status_code == 200, r.text
    return {'token':r.json()['token']}


def seed_periodic(c, *, cached=False, extras=False, old=False, other=False):
    obs_id = seed_observation(c,cached=cached)
    with c.app.state.storage.session() as db:
        obs=ObservationRepository(db).get(UUID(obs_id))
        scan=db.get(LocalScan,str(obs.scan_id))
        scan.source='PERIODIC'
        if old:
            scan.requested_at_utc=(datetime.now(timezone.utc)-timedelta(days=1)).isoformat()
        if other:
            scan.interface_id='other'
        db.commit()
        if extras:
            ObservationRepository(db).add_many(obs.scan_id,[obs.model_copy(update={'observation_id':uuid4(),'bssid':'02:00:00:00:00:02'})])
        return str(obs.scan_id),obs_id


def poll(c, token):
    r=c.post(ROOT+'/poll',headers=HEADERS,json=token)
    assert r.status_code == 200, r.text
    return r.json()


def test_scoped_new_periodic_deduplicates_and_stays_experimental(client):
    c=client
    seed_periodic(c,old=True)
    token=begin(c)
    seed_observation(c) # manual ignored
    assert poll(c,token) is None
    scan_id,obs_id=seed_periodic(c,extras=True)
    first=poll(c,token)
    assert first['scan_id']==scan_id and first['total']==2
    assert first['newly_analyzed']==1 and first['already_recorded']==0 and first['skipped_unauthorized']==1
    assert first['eligible']==1
    with c.app.state.storage.session() as db:
        row=db.get(ExperimentalResultRow,(obs_id,experimental_candidate.VERSION)); before=row.analyzed_at_utc
    seed_periodic(c,other=True)
    repeat=poll(c,token)
    assert repeat['scan_id']==scan_id and repeat['newly_analyzed']==0 and repeat['already_recorded']==1
    with c.app.state.storage.session() as db:
        assert db.get(ExperimentalResultRow,(obs_id,experimental_candidate.VERSION)).analyzed_at_utc==before
    assert c.get(BASE+'/history',headers=HEADERS).json()['total']==1
    assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['total']==0
    assert c.get('/api/v1/analyses',headers=HEADERS).json()['total']==0
    assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json()=={'available':False,'automatic':False,'shared':False}
    assert c.post(BASE+'/auto',headers=HEADERS,json={'enabled':True}).status_code==409
    assert c.post(BASE+'/publication',headers=HEADERS,json={'enabled':True}).status_code==409


def test_cached_and_authorization_removal(client):
    c=client; token=begin(c)
    seed_periodic(c,cached=True)
    first=poll(c,token)
    assert first['newly_analyzed']==1 and first['eligible']==0 and first['indications']==0
    with c.app.state.storage.session() as db:
        db.execute(delete(ScientificAccessPoint)); db.commit()
    second=poll(c,token)
    assert second['skipped_unauthorized']==1 and second['already_recorded']==0


def test_activation_stop_reload_and_expiration(client,monkeypatch):
    c=client
    assert c.get(BASE+'/status',headers=HEADERS).json()['available'] is True
    assert c.post(BASE+'/unload',headers=HEADERS).status_code==200
    assert c.post(ROOT+'/start',headers=HEADERS,json=START).status_code==409
    token=begin(c)
    assert c.post(ROOT+'/stop',headers=HEADERS,json=token).json()=={'stopped':True}
    assert c.post(ROOT+'/poll',headers=HEADERS,json=token).status_code==409
    token=begin(c)
    c.post(BASE+'/unload',headers=HEADERS)
    assert c.post(ROOT+'/poll',headers=HEADERS,json=token).status_code==409
    c.post(BASE+'/load',headers=HEADERS)
    assert c.post(ROOT+'/poll',headers=HEADERS,json=token).status_code==409
    monkeypatch.setattr(candidate_monitor,'monotonic',lambda:100)
    token=begin(c)
    monkeypatch.setattr(candidate_monitor,'monotonic',lambda:161)
    assert c.post(ROOT+'/poll',headers=HEADERS,json=token).status_code==409


def test_confirmation_admin_and_production(client,monkeypatch):
    c=client; token=begin(c)
    assert c.post(ROOT+'/start',headers=HEADERS,json={'interface_id':'fixture'}).status_code==422
    monkeypatch.setenv('ETD_APP_ENV','production')
    assert c.post(ROOT+'/poll',headers=HEADERS,json=token).status_code==403
    monkeypatch.delenv('ETD_APP_ENV')
    c.event_hooks['request'].clear()
    for suffix,body in [('start',START),('poll',token),('stop',token)]:
        assert c.post(ROOT+'/'+suffix,headers=HEADERS,json=body).status_code==403


def test_processes_intermediate_completed_scans(client):
    c=client; token=begin(c)
    first, _ = seed_periodic(c)
    second, _ = seed_periodic(c)
    assert poll(c,token)['scan_id']==first
    assert poll(c,token)['scan_id']==second
    repeat=poll(c,token)
    assert repeat['scan_id']==second and repeat['newly_analyzed']==0
    assert c.get(BASE+'/history',headers=HEADERS).json()['total']==2
