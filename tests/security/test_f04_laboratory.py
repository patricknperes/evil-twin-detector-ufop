import json
from fastapi.testclient import TestClient
from etd_local_api.api import create_app
from etd_local_api.settings import Settings
from etd_local_api.laboratory import Laboratory, JobInput
from tests.security.test_f01_permissions import grant, HEADERS, TOKEN, KEY, ACTOR
import pytest

ROUTE='/api/v1/laboratory/jobs'


def send(client, obj):
    body=json.dumps(obj).encode()
    return client.post(ROUTE, content=body, headers={**grant('POST',ROUTE,body),'content-type':'application/json'})


def test_laboratory_http_requires_admin_and_valid_input(tmp_path):
    with TestClient(create_app(Settings('127.0.0.1',58435,TOKEN,tmp_path,KEY,ACTOR,True))) as c:
        assert c.get(ROUTE,headers=HEADERS).status_code==403
        assert c.post(ROUTE,headers=HEADERS,json={'operation':'assemble','confirm':True}).status_code==403
        assert c.get(ROUTE,headers=grant('GET',ROUTE,actor='22222222-2222-4222-8222-222222222222')).status_code==403
        assert c.get(ROUTE,headers=grant('GET',ROUTE)).json()['jobs']==[]
        for payload in [{'operation':'shell','confirm':True},{'operation':'assemble','confirm':False},
                        {'operation':'assemble','confirm':True,'path':'../../elsewhere'},
                        {'operation':'train','dataset_id':'../x','confirm':True},
                        {'operation':'train','profile':'contextual_v1','confirm':True}]:
            assert send(c,payload).status_code==422
        assert send(c,{'operation':'train','dataset_id':'a'*32,'confirm':True}).status_code==422
        assert c.get('/health',headers=HEADERS).status_code==200


def test_job_is_persistent_and_missing_exports_fail(tmp_path,monkeypatch):
    monkeypatch.setenv('ETD_DATASET_PSEUDONYM_KEY','ab'*32)
    with TestClient(create_app(Settings('127.0.0.1',58435,TOKEN,tmp_path,KEY,ACTOR,True))) as c:
        assert send(c,{'operation':'assemble','confirm':True}).status_code==422
        response=send(c,{'operation':'assemble','session_ids':['a'*64],'confirm':True}); assert response.status_code==202
        c.app.state.laboratory.worker.join(10)
        job=c.get(ROUTE,headers=grant('GET',ROUTE)).json()['jobs'][0]
        assert job['id']==response.json()['id'] and job['status']=='FAILED'
        assert job['result'] is None
    assert Laboratory(tmp_path,True).snapshot()['jobs'][0]['status']=='FAILED'
    assert Laboratory(tmp_path/'other',True).snapshot()['jobs']==[]


def test_disabled_installation(tmp_path):
    with TestClient(create_app(Settings('127.0.0.1',58435,TOKEN,tmp_path,KEY,ACTOR))) as c:
        assert c.get(ROUTE,headers=grant('GET',ROUTE)).json()=={'enabled':False,'workspace':None,'jobs':[]}
        assert send(c,{'operation':'assemble','confirm':True}).status_code==503


def test_interrupted_receipt_preserved(tmp_path):
    lab=Laboratory(tmp_path,True)
    id='a'*32; (lab.root/id).mkdir()
    lab.save({'id':id,'operation':'train','created_at':'2026-01-01','status':'RUNNING'})
    assert Laboratory(tmp_path,True).snapshot()['jobs'][0]['status']=='INTERRUPTED'


def test_symlink_refused(tmp_path):
    from etd_local_api.laboratory import safe
    lab=Laboratory(tmp_path/'profile',True)
    target=tmp_path/'outside';target.mkdir()
    link=lab.root/'link'
    try:link.symlink_to(target,target_is_directory=True)
    except OSError:pytest.skip('Symlink permissions unavailable')
    with pytest.raises(ValueError):safe(link/'input.json',lab.root)
