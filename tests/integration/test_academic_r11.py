"""Synthetic fixtures only. Never access the real candidate or a protected dataset."""
from dataclasses import replace
import sys
import pytest
from etd_local_api import academic_runtime, experimental_candidate
from etd_local_api.settings import Settings
from tests.integration.test_experimental_api_r07 import BASE, HEADERS, seed_observation, synthetic_model
from test_r10_candidate_runtime import fixture


def test_academic_gate_and_ap_registry(tmp_path, monkeypatch, signed_admin_client):
    root = tmp_path / 'embedded'
    bundle = root / 'etd_runtime' / academic_runtime.RESOURCE
    bundle.mkdir(parents=True)
    monkeypatch.setattr(sys, 'frozen', True, raising=False)
    monkeypatch.setattr(sys, '_MEIPASS', str(root), raising=False)
    monkeypatch.setenv('ETD_APP_ENV', 'academic')
    monkeypatch.setenv('ETD_R10_CANDIDATE_MODEL', str(tmp_path/'untrusted'))
    model = synthetic_model()
    candidate = replace(model,version=experimental_candidate.VERSION,
        estimators={'one_class_svm':model.estimators['one_class_svm']},
        thresholds={'one_class_svm':model.thresholds['one_class_svm']})
    calls = []
    def load(path):
        calls.append(path)
        return candidate
    monkeypatch.setattr(experimental_candidate,'load_candidate',load)
    settings = Settings('127.0.0.1',58435,HEADERS['x-etd-runtime-key'],tmp_path/'data')
    with signed_admin_client(settings) as c:
        assert c.get(BASE+'/status',headers=HEADERS).json()['available'] is True
        assert calls == [bundle]
        result = c.post(BASE+'/load',headers=HEADERS,json={})
        assert result.status_code == 200, result.text
        assert calls == [bundle,bundle] and result.json()['scientific_approved'] is False
        assert result.json()['production_approved'] is False
        env = c.post('/api/v1/science/environments',headers=HEADERS,json={'code':'ACADEMIC_FIXTURE','description':'Synthetic only'})
        assert env.status_code == 201,env.text
        base = '/api/v1/science/environments/'+env.json()['environment_id']
        ap = {'label':'fixture','ssid':'fixture','bssid':'02:00:00:00:00:01','authorization_note':'test only','operator_authorized':True}
        assert c.post(base+'/access-points',headers=HEADERS,json=ap).status_code==201
        assert c.get(base,headers=HEADERS).status_code==200
        assert c.post(base+'/sessions',headers=HEADERS,json={}).status_code==403
        assert c.get('/api/v1/laboratory/jobs',headers=HEADERS).status_code==403
        obs_id = seed_observation(c)
        r = c.post(BASE+'/analyze',headers=HEADERS,json={'observation_id':obs_id})
        assert r.status_code==200,r.text
        assert c.get(BASE+'/history',headers=HEADERS).json()['total']==1
        evidence = c.post(BASE+'/evidence',headers=HEADERS,json={'observation_ids':[obs_id]})
        assert evidence.status_code == 200, evidence.text
        assert evidence.json()['items'][0]['candidate']['analysis']['version']=='0.2.0-candidate'
        obs_id2=seed_observation(c)
        page=c.post(BASE+'/evaluate-page',headers=HEADERS,json={'observation_ids':[obs_id2],'confirmation':'AUTHORIZED_EXPERIMENTAL_PAGE'})
        assert page.status_code==200,page.text
        assert page.json()['items'][0]['candidate_state']=='SCORED'
        assert c.get(BASE+'/history',headers=HEADERS).json()['total']==2
        assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['total']==0
        assert c.get('/api/v1/analyses',headers=HEADERS).json()['total']==0
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json()=={'available':False,'automatic':False,'shared':False}
        assert c.post(BASE+'/auto',headers=HEADERS,json={'enabled':True}).status_code==409
        assert c.post(BASE+'/publication',headers=HEADERS,json={'enabled':True}).status_code==409
        c.event_hooks['request'].clear()
        assert c.get(BASE+'/status',headers=HEADERS).status_code==403
        assert c.get(base,headers=HEADERS).status_code==403


def test_frozen_loader_only_embedded_pinned_bytes(tmp_path, monkeypatch):
    root=tmp_path/'root'
    bundle=root/'etd_runtime'/academic_runtime.RESOURCE
    bundle.mkdir(parents=True)
    pins,digest=fixture(bundle)
    monkeypatch.setattr(experimental_candidate,'INVENTORY',pins)
    monkeypatch.setattr(experimental_candidate,'INVENTORY_HASH',digest)
    monkeypatch.setattr(sys,'frozen',True,raising=False)
    monkeypatch.setattr(sys,'_MEIPASS',str(root),raising=False)
    monkeypatch.setenv('ETD_APP_ENV','academic')
    assert experimental_candidate.load_candidate(bundle).version == experimental_candidate.VERSION
    with pytest.raises(experimental_candidate.ExperimentalModelError,match='DEVELOPMENT_ONLY'):
        experimental_candidate.load_candidate(tmp_path/'other')
    monkeypatch.setenv('ETD_APP_ENV','production')
    with pytest.raises(experimental_candidate.ExperimentalModelError,match='DEVELOPMENT_ONLY'):
        experimental_candidate.load_candidate(bundle)


def test_staging_copies_only_pinned_candidate(tmp_path, monkeypatch):
    from scripts.stage_academic_candidate import stage
    source=tmp_path/'source'
    source.mkdir()
    pins,digest=fixture(source)
    monkeypatch.setattr(experimental_candidate,'INVENTORY',pins)
    monkeypatch.setattr(experimental_candidate,'INVENTORY_HASH',digest)
    (source/'unrelated.txt').write_text('must not ship')
    target=tmp_path/'stage'
    proof=stage(source,target)
    assert proof['scientific_approved'] is False
    assert proof['production_approved'] is False
    assert set(p.name for p in target.iterdir())==set(pins)|{'inventory.json'}
    with pytest.raises(ValueError):
        stage(source,target)
    (source/'scaler.joblib').write_bytes(b'not trusted')
    with pytest.raises(experimental_candidate.ExperimentalModelError):
        stage(source,tmp_path/'bad')
    assert not (tmp_path/'bad').exists()
