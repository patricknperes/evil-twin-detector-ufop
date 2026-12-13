"""F08-R07 HTTP integration checks with temporary storage and synthetic models."""
from datetime import datetime, timezone
from uuid import uuid4

import numpy as np
import pytest
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler
from sklearn.svm import OneClassSVM

from evil_twin_contracts.models import ScanSession, WifiObservation
from etd_local_api import api
from etd_local_api.experimental_inference import ExperimentalModel, ExperimentalModelError
from etd_local_api.repositories import ObservationRepository, ScanRepository
from etd_local_api.settings import Settings
from etd_local_api.models import ScientificEnvironment, ScientificAccessPoint
from sqlalchemy import select

BASE = '/api/v1/model/experimental'
HEADERS = {'x-etd-runtime-key': 'x' * 48}


def seed_observation(client, *, cached=False, status='COMPLETED'):
    now = datetime.now(timezone.utc)
    scan = ScanSession(scan_id=uuid4(), platform='WINDOWS', interface_id='fixture',
                       requested_at_utc=now, finished_at_utc=now, status=status,
                       source='MANUAL', error_code=None, duration_ms=10)
    obs = WifiObservation(observation_id=uuid4(), scan_id=scan.scan_id,
                          captured_at_utc=now, platform='WINDOWS', collector_version='fixture',
                          interface_id='fixture', ssid='fixture', bssid='02:00:00:00:00:01',
                          signal_dbm=-52, channel=56, frequency_mhz=5280,
                          security_protocol='WPA2', authentication_type='PSK', cipher='CCMP',
                          is_connected=False, is_cached=cached,
                          quality_flags=['SCAN_CACHED_OBSERVATION'] if cached else [])
    with client.app.state.storage.session() as db:
        if db.scalar(select(ScientificAccessPoint.ap_id).limit(1)) is None:
            env_id = str(uuid4())
            db.add(ScientificEnvironment(environment_id=env_id, code="FIXTURE", description="test", created_at_utc=now.isoformat()))
            db.flush()
            db.add(ScientificAccessPoint(ap_id=str(uuid4()), environment_id=env_id, label="fixture", ssid="fixture", bssid="02:00:00:00:00:01", authorization_note="test only", created_at_utc=now.isoformat()))
            db.commit()
        ScanRepository(db).create(scan)
        ObservationRepository(db).add_many(scan.scan_id, [obs])
    return str(obs.observation_id)


@pytest.fixture
def client(tmp_path, monkeypatch, signed_admin_client):
    monkeypatch.setenv('ETD_EXPLORATORY_MODEL', str(tmp_path / 'model'))
    settings = Settings('127.0.0.1', 58435, HEADERS['x-etd-runtime-key'], tmp_path / 'data', laboratory_enabled=True)
    with signed_admin_client(settings) as c:
        yield c


def synthetic_model():
    X = np.array([[-52,56,5280],[-53,56,5280],[-54,56,5280],[-51,56,5280]], dtype=float)
    scaler = StandardScaler().fit(X)
    Z = scaler.transform(X)
    return ExperimentalModel(scaler, {'one_class_svm': OneClassSVM().fit(Z),
                                     'isolation_forest': IsolationForest(n_estimators=5, random_state=42).fit(Z)},
                             {'one_class_svm': 0.5, 'isolation_forest': 0.5})


@pytest.mark.parametrize('method, route', [('GET','status'),('POST','load'),('POST','analyze'),('POST','unload')])
def test_admin_required(client, method, route):
    client.event_hooks['request'].clear()
    assert client.request(method, f'{BASE}/{route}').status_code == 401
    assert client.request(method, f'{BASE}/{route}', headers=HEADERS).status_code == 403


def test_load_analyze_unload(client, monkeypatch, tmp_path):
    calls = []
    def loader(path):
        calls.append(path)
        return synthetic_model()
    monkeypatch.setattr(api, 'load_experimental_model', loader)
    assert client.get(BASE+'/status', headers=HEADERS).json()['available'] is False
    obs = seed_observation(client)
    cached = seed_observation(client, cached=True)
    pending = seed_observation(client, status='RUNNING')
    assert client.post(BASE+'/analyze', headers=HEADERS, json={'observation_id': obs}).status_code == 409
    loaded = client.post(BASE+'/load', headers=HEADERS, json={})
    assert loaded.status_code == 200, loaded.text
    assert loaded.json()['available'] is True
    assert calls == [tmp_path / 'model']
    assert loaded.json()['scientific_approved'] is False
    result = client.post(BASE+'/analyze', headers=HEADERS, json={'observation_id': obs})
    assert result.status_code == 200, result.text
    assert result.json()['eligibility'] == 'ELIGIBLE'
    assert set(result.json()['results']) == {'one_class_svm','isolation_forest'}
    rejected = client.post(BASE+'/analyze', headers=HEADERS, json={'observation_id': cached})
    assert rejected.status_code == 200 and rejected.json()['results'] == {}
    assert rejected.json()['eligibility'] == 'INSUFFICIENT_CONTEXT'
    assert client.post(BASE+'/analyze', headers=HEADERS, json={'observation_id': pending}).status_code == 409
    assert client.post(BASE+'/analyze', headers=HEADERS, json={'observation_id': str(uuid4())}).status_code == 404
    assert client.post(BASE+'/analyze', headers=HEADERS, json={'observation_id': obs, 'rssi_dbm': -20}).status_code == 422
    official = client.get('/api/v1/model/active', headers=HEADERS).json()
    assert official['available'] is False and official['reason_code'] == 'MODEL_NOT_ACTIVATED'
    assert client.get('/api/v1/analyses', headers=HEADERS).json()['total'] == 0
    assert client.post(BASE+'/unload', headers=HEADERS).json()['available'] is False
    assert client.post(BASE+'/analyze', headers=HEADERS, json={'observation_id': obs}).status_code == 409


def test_failed_reload_clears_previous_model(client, monkeypatch):
    monkeypatch.setattr(api, 'load_experimental_model', lambda path: synthetic_model())
    assert client.post(BASE+'/load', headers=HEADERS).status_code == 200
    def fail(path):
        raise ExperimentalModelError('EXPERIMENTAL_ARTIFACT_DIGEST_MISMATCH')
    monkeypatch.setattr(api, 'load_experimental_model', fail)
    result = client.post(BASE+'/load', headers=HEADERS)
    assert result.status_code == 409
    assert result.json()['error']['message'] == 'EXPERIMENTAL_ARTIFACT_DIGEST_MISMATCH'
    assert client.get(BASE+'/status', headers=HEADERS).json()['available'] is False


def test_missing_directory(tmp_path, monkeypatch, signed_admin_client):
    monkeypatch.delenv('ETD_EXPLORATORY_MODEL', raising=False)
    settings = Settings('127.0.0.1', 58435, HEADERS['x-etd-runtime-key'], tmp_path, laboratory_enabled=True)
    with signed_admin_client(settings) as c:
        response = c.post(BASE+'/load', headers=HEADERS)
        assert response.status_code == 409
        assert response.json()['error']['message'] == 'EXPERIMENTAL_DIRECTORY_NOT_CONFIGURED'


def test_disabled_runtime(tmp_path, signed_admin_client):
    settings = Settings('127.0.0.1', 58435, HEADERS['x-etd-runtime-key'], tmp_path)
    with signed_admin_client(settings) as c:
        for method, route in [('GET','status'),('POST','load'),('POST','unload')]:
            assert c.request(method, BASE+'/'+route, headers=HEADERS).status_code == 403


def test_frozen_runtime(client, monkeypatch):
    monkeypatch.setattr(api.sys, 'frozen', True, raising=False)
    assert client.get(BASE+'/status', headers=HEADERS).status_code == 403
    assert client.post(BASE+'/load', headers=HEADERS).status_code == 403


def test_explicit_production_runtime(client, monkeypatch):
    monkeypatch.setenv('ETD_APP_ENV', 'production')
    for method, route in [('GET','status'),('POST','load'),('POST','analyze'),('POST','unload')]:
        assert client.request(method, BASE+'/'+route, headers=HEADERS, **({'json': {'observation_id': str(uuid4())}} if route == 'analyze' else {})).status_code == 403


def test_r08_batch_history_permission_and_cascade(client, monkeypatch):
    from uuid import UUID
    from etd_local_api.models import LocalScan
    model = synthetic_model()
    model.thresholds['one_class_svm'] = -100.0
    monkeypatch.setattr(api, 'load_experimental_model', lambda _: model)
    obs_id = seed_observation(client)
    with client.app.state.storage.session() as db:
        original = ObservationRepository(db).get(UUID(obs_id))
        scan_id = original.scan_id
        unauthorized = original.model_copy(update={'observation_id': uuid4(), 'bssid': '02:00:00:00:00:02'})
        ObservationRepository(db).add_many(scan_id, [unauthorized])
    assert client.post(BASE+'/load', headers=HEADERS).status_code == 200
    response = client.post(BASE+'/analyze', headers=HEADERS, json={'observation_id':str(unauthorized.observation_id)})
    assert response.status_code == 409
    assert response.json()['error']['message'] == 'EXPERIMENTAL_AP_NOT_AUTHORIZED'
    for _ in range(2):
        response = client.post(BASE+'/batch', headers=HEADERS, json={'scan_id':str(scan_id)})
        assert response.status_code == 200, response.text
        assert response.json() == {'processed':1,'skipped_unauthorized':1}
    response = client.get('/api/v1/experimental-results', headers=HEADERS)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data['total'] == 1 and data['items'][0]['analysis']['observation_id'] == obs_id
    assert 'bssid' not in data['items'][0]
    endpoint = '/api/v1/experimental-results'
    assert client.get(endpoint, headers=HEADERS, params={'result':'ANOMALY_INDICATION'}).json()['total'] == 1
    assert client.get(endpoint, headers=HEADERS, params={'result':'NO_ALERT'}).json()['total'] == 0
    assert client.get(endpoint, headers=HEADERS, params={'result':'INSUFFICIENT'}).json()['total'] == 0
    assert client.get(endpoint, headers=HEADERS, params={'query':'__no_matching_network__'}).json()['total'] == 0
    assert client.get(endpoint, headers=HEADERS, params={'query':data['items'][0]['ssid']}).json()['total'] == 1
    assert client.get(endpoint, headers=HEADERS, params={'result':'UNKNOWN'}).status_code == 422
    assert client.get('/api/v1/experimental-results', headers=HEADERS, params={'alerts_only':True}).json()['total'] == 1
    assert client.get('/api/v1/experimental-results', headers=HEADERS, params={'scan_id':str(uuid4())}).json()['total'] == 0
    assert client.get('/api/v1/experimental-results', headers=HEADERS, params={'observation_id':obs_id}).json()['total'] == 1
    assert client.get('/api/v1/analyses', headers=HEADERS).json()['total'] == 0
    client.event_hooks['request'].clear()
    assert client.get('/api/v1/experimental-results').status_code == 401
    assert client.get('/api/v1/experimental-results', headers=HEADERS).status_code == 200
    for method, suffix in [('POST','batch'),('POST','auto'),('GET','auto'),('GET','history')]:
        assert client.request(method,BASE+'/'+suffix,headers=HEADERS).status_code == 403
    with client.app.state.storage.session() as db:
        db.delete(db.get(LocalScan,str(scan_id)))
        db.commit()
    assert client.get('/api/v1/experimental-results', headers=HEADERS).json()['total'] == 0


def test_r08_auto_explicit_and_unload(client, monkeypatch):
    from uuid import UUID
    monkeypatch.setattr(api,'load_experimental_model',lambda _:synthetic_model())
    obs_id = seed_observation(client)
    with client.app.state.storage.session() as db:
        scan_id = ObservationRepository(db).get(UUID(obs_id)).scan_id
    assert client.get(BASE+'/auto',headers=HEADERS).json() == {'enabled':False}
    assert client.post(BASE+'/auto',headers=HEADERS,json={'enabled':True}).status_code == 409
    assert client.post(BASE+'/load',headers=HEADERS).status_code == 200
    # Exercise the same completion hook used by the scanner worker.
    complete = client.app.state.scanner._on_scan_complete
    complete(scan_id)
    assert client.get('/api/v1/experimental-results',headers=HEADERS).json()['total'] == 0
    assert client.post(BASE+'/auto',headers=HEADERS,json={'enabled':True}).json() == {'enabled':True}
    complete(scan_id)
    assert client.get('/api/v1/experimental-results',headers=HEADERS).json()['total'] == 1
    assert client.post(BASE+'/unload',headers=HEADERS).status_code == 200
    assert client.get(BASE+'/auto',headers=HEADERS).json() == {'enabled':False}
    assert client.get('/api/v1/experimental-results',headers=HEADERS).json()['total'] == 1
