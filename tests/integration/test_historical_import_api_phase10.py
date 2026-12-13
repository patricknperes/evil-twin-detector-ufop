"""Prepared API grants, tenancy and persistence tests; do not run before Phase 15."""
import base64
import hashlib
import hmac
import json
import secrets
import time
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient

from etd_local_api.api import create_app
from etd_local_api.settings import Settings


def signed_grant(key: str, actor: str, method: str, route: str, body: bytes=b'', nonce=None):
    payload={'actor':actor,'method':method,'route':route,'expires':int(time.time())+40,
             'nonce':nonce or secrets.token_hex(16),'sha256':hashlib.sha256(body).hexdigest()}
    encoded=base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip('=')
    signature=hmac.new(bytes.fromhex(key),encoded.encode(),hashlib.sha256).hexdigest()
    return f'{encoded}.{signature}'


def setup(tmp_path: Path):
    key=secrets.token_hex(32)
    settings=Settings(host='127.0.0.1',port=65010,token='s'*48,data_dir=tmp_path,import_gate_key=key)
    return key,settings


def test_unprivileged_local_runtime_token_cannot_access_admin_imports(tmp_path: Path):
    key,settings=setup(tmp_path)
    with TestClient(create_app(settings)) as client:
        for path in ('/api/v1/admin/imports','/api/v1/admin/imports?limit=20&offset=0'):
            res=client.get(path,headers={'x-etd-runtime-key':settings.token})
            assert res.status_code==403
        assert client.get('/api/v1/admin/imports',headers={
            'x-etd-admin-grant':signed_grant(key,str(uuid4()),'GET','/api/v1/admin/imports')}).status_code==401


def test_one_shot_import_grant_and_tenant_isolation(tmp_path: Path):
    key,settings=setup(tmp_path)
    alice,bob=str(uuid4()),str(uuid4())
    route='/api/v1/admin/imports/upload'
    csv_data=(b'ssid,bssid,captured_at_utc,platform,interface_id\n'
              b'UFOP,12:34:56:78:90:AB,2026-09-01T10:00:00Z,WINDOWS,wlan0\n')
    def headers(actor,method,path,data=b'',nonce=None):
        return {'x-etd-runtime-key':settings.token,
                'x-etd-admin-grant':signed_grant(key,actor,method,path,data,nonce),
                'x-etd-filename':'import.csv'}
    with TestClient(create_app(settings)) as client:
        grant_headers=headers(alice,'POST',route,csv_data)
        created=client.post(route,content=csv_data,headers=grant_headers)
        assert created.status_code==201,created.text
        job_id=created.json()['import_id']
        assert created.json()['preview']['row_count']==1
        assert client.post(route,content=csv_data,headers=grant_headers).status_code==403
        detail=f'/api/v1/admin/imports/{job_id}'
        assert client.get(detail,headers=headers(bob,'GET',detail)).status_code==404
        assert client.get(detail,headers=headers(alice,'GET',detail)).status_code==200
        start=f'{detail}/start'
        payload={'field_mapping':{k:k for k in ('ssid','bssid','captured_at_utc','platform','interface_id')},
                 'reference_id':str(uuid4()),'model_version':'requires-approved-release'}
        body=json.dumps(payload).encode()
        start_headers=headers(alice,'POST',start,body)
        start_headers['content-type']='application/json'
        denied=client.post(start,content=body,headers=start_headers)
        assert denied.status_code==409
        assert denied.json()['error']['code']=='MODEL_NOT_ACTIVATED'
        cancel=f'{detail}/cancel'
        assert client.post(cancel,headers=headers(alice,'POST',cancel)).json()['status']=='CANCELLED'
        assert not list((tmp_path/'historical_imports').glob('*.data'))


def test_client_cannot_swap_signed_path_or_payload(tmp_path: Path):
    key,settings=setup(tmp_path)
    actor=str(uuid4())
    with TestClient(create_app(settings)) as client:
        original='/api/v1/admin/imports?limit=20&offset=0'
        grant=signed_grant(key,actor,'GET',original)
        changed='/api/v1/admin/imports?limit=10&offset=0'
        response=client.get(changed,headers={'x-etd-runtime-key':settings.token,
                                            'x-etd-admin-grant':grant})
        assert response.status_code==403
