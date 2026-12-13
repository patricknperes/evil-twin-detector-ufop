from dataclasses import replace
from etd_local_api import api, experimental_candidate
from etd_local_api.settings import Settings
from tests.integration.test_experimental_api_r07 import BASE, HEADERS, seed_observation, synthetic_model

def test_manual_candidate_is_admin_only(tmp_path, monkeypatch, signed_admin_client):
    model=synthetic_model()
    candidate=replace(model,version=experimental_candidate.VERSION,
                      estimators={'one_class_svm':model.estimators['one_class_svm']},
                      thresholds={'one_class_svm':model.thresholds['one_class_svm']})
    monkeypatch.setenv('ETD_R10_CANDIDATE_MODEL',str(tmp_path/'candidate'))
    monkeypatch.setattr(experimental_candidate,'load_candidate',lambda _:candidate)
    settings=Settings('127.0.0.1',58435,HEADERS['x-etd-runtime-key'],tmp_path/'data',laboratory_enabled=True)
    with signed_admin_client(settings) as c:
        obs=seed_observation(c)
        assert c.post(BASE+'/load',headers=HEADERS).json()['version']==experimental_candidate.VERSION
        assert c.post(BASE+'/auto',headers=HEADERS,json={'enabled':True}).status_code==409
        assert c.post(BASE+'/publication',headers=HEADERS,json={'enabled':True}).status_code==409
        result=c.post(BASE+'/analyze',headers=HEADERS,json={'observation_id':obs})
        assert result.status_code==200,result.text
        assert set(result.json()['results'])=={'one_class_svm'}
        assert c.get(BASE+'/history',headers=HEADERS).json()['total']==1
        assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['total']==0
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json()=={'available':False,'automatic':False,'shared':False}
        assert c.get('/api/v1/analyses',headers=HEADERS).json()['total']==0
        c.event_hooks['request'].clear()
        assert c.get(BASE+'/history',headers=HEADERS).status_code==403
        assert c.post(BASE+'/load',headers=HEADERS).status_code==403
