"""Real HTTP enforcement; synthetic grants simulate the trusted Electron signer."""
import base64
import hashlib
import hmac
import json
import time
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from etd_local_api.api import create_app
from etd_local_api.settings import Settings

KEY = 'ab' * 32
ACTOR = '11111111-1111-4111-8111-111111111111'
TOKEN = 'x' * 48
HEADERS = {'x-etd-runtime-key': TOKEN}


def grant(method, route, body=b'', actor=ACTOR, expiry=None):
    payload = dict(actor=actor, method=method, route=route, expires=expiry or int(time.time())+45,
                   nonce=uuid4().hex, sha256=hashlib.sha256(body).hexdigest())
    encoded = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip('=')
    return {**HEADERS, 'x-etd-admin-grant': encoded+'.'+hmac.new(bytes.fromhex(KEY),encoded.encode(),hashlib.sha256).hexdigest()}


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(Settings('127.0.0.1', 58435, TOKEN, tmp_path, KEY, ACTOR))) as c:
        yield c


@pytest.mark.parametrize('method,route',[
    ('GET','/api/v1/science/environments'),('POST','/api/v1/science/environments'),
    ('GET','/api/v1/science/environments/'+ACTOR),
    ('POST','/api/v1/science/environments/'+ACTOR+'/access-points'),
    ('POST','/api/v1/science/environments/'+ACTOR+'/sessions'),
    ('POST','/api/v1/science/sessions/'+ACTOR+'/export'),
    ('POST','/api/v1/science/sessions/'+ACTOR+'/close'),
    ('GET','/api/v1/model/active'),('GET','/api/v1/references'),('GET','/api/v1/references/'+ACTOR),
    ('GET','/api/v1/diagnostics'),('GET','/api/v1/observability/overview'),
    ('GET','/api/v1/observability/performance?limit=5'),('POST','/api/v1/reports/export'),
])
def test_runtime_key_alone_cannot_access_admin(client,method,route):
    assert client.request(method,route,headers=HEADERS).status_code==403
    assert client.request(method,route).status_code==401


def test_valid_grant_is_exact_single_use_and_account_bound(client):
    route='/api/v1/science/environments'
    headers=grant('GET',route)
    assert client.get(route,headers=headers).status_code==200
    assert client.get(route,headers=headers).status_code==403
    assert client.get(route,headers=grant('GET','/api/v1/references')).status_code==403
    assert client.get(route,headers=grant('POST',route)).status_code==403
    assert client.get(route,headers=grant('GET',route,actor='22222222-2222-4222-8222-222222222222')).status_code==403
    assert client.get(route,headers=grant('GET',route,expiry=int(time.time())-10)).status_code==403
    bad=grant('GET',route);bad['x-etd-admin-grant']+='0'
    assert client.get(route,headers=bad).status_code==403
    body=b'{"code":"LAB","description":"fixture"}'
    headers=grant('POST',route,body);headers['content-type']='application/json'
    assert client.post(route,content=body+b' ',headers=headers).status_code==403
    assert client.post(route,content=body,headers=headers).status_code==201


def test_regular_monitoring_remains_available(client):
    for route in ('/health','/api/v1/runtime/status','/api/v1/ui/dashboard','/api/v1/scans','/api/v1/networks',
                  '/api/v1/analyses','/api/v1/scanner/status','/api/v1/observability/alerts','/api/v1/ui/preferences'):
        assert client.get(route,headers=HEADERS).status_code==200, route


def test_missing_gate_configuration_fails_closed(tmp_path):
    with TestClient(create_app(Settings('127.0.0.1',58436,TOKEN,tmp_path))) as client:
        assert client.get('/api/v1/science/environments',headers=HEADERS).status_code==403
        assert client.get('/health',headers=HEADERS).status_code==200
