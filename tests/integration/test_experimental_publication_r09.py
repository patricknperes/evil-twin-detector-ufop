"""R09 publication, profile isolation and revocation."""
from uuid import UUID, uuid4
from fastapi.testclient import TestClient
from sqlalchemy import select
from etd_local_api import api, experimental_publication as publication
from etd_local_api.experimental_inference import ExperimentalModelError
from etd_local_api.models import ScientificAccessPoint
from etd_local_api.repositories import ObservationRepository, ScanRepository
from etd_local_api.settings import Settings
from tests.integration.test_experimental_api_r07 import BASE, HEADERS, seed_observation, synthetic_model


def config(tmp_path, monkeypatch):
    policy = tmp_path / 'publication.json'
    monkeypatch.setenv('ETD_EXPERIMENTAL_PUBLICATION_PATH', str(policy))
    monkeypatch.setenv('ETD_EXPLORATORY_MODEL', str(tmp_path / 'model'))
    monkeypatch.delenv('ETD_APP_ENV', raising=False)
    def settings(name):
        return Settings('127.0.0.1', 58435, HEADERS['x-etd-runtime-key'], tmp_path / name,
                        profile_id=str(uuid4()), laboratory_enabled=True)
    return policy, settings


def test_publication_restart_isolation_and_revocation(tmp_path, monkeypatch, signed_admin_client):
    policy, settings = config(tmp_path, monkeypatch)
    monkeypatch.setattr(api, 'load_experimental_model', lambda _: synthetic_model())
    admin, user = settings('admin'), settings('user')
    with signed_admin_client(admin) as c:
        oid = seed_observation(c)
        with c.app.state.storage.session() as db:
            obs = ObservationRepository(db).get(UUID(oid))
            scan = ScanRepository(db).get(obs.scan_id)
        assert c.get(BASE+'/publication',headers=HEADERS).json() == {'enabled':False,'authorized_count':0}
        assert c.post(BASE+'/publication',headers=HEADERS,json={'enabled':True}).status_code == 409
        assert c.post(BASE+'/load',headers=HEADERS).status_code == 200
        assert c.post(BASE+'/publication',headers=HEADERS,json={'enabled':True}).json() == {'enabled':True,'authorized_count':1}
        c.app.state.scanner._on_scan_complete(scan.scan_id)
        assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['total'] == 1
    assert 'fixture' not in policy.read_text() and '02:00:00' not in policy.read_text()
    with TestClient(api.create_app(user)) as c:
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json() == {'available':True,'automatic':True,'shared':True}
        assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['total'] == 0
        for method, suffix in [('GET','publication'),('POST','publication'),('POST','load'),('POST','auto'),('POST','batch')]:
            assert c.request(method,BASE+'/'+suffix,headers=HEADERS).status_code == 403
        assert c.get('/api/v1/experimental-runtime').status_code == 401
        scan_id = uuid4()
        clone = scan.model_copy(update={'scan_id':scan_id})
        known = obs.model_copy(update={'scan_id':scan_id,'observation_id':uuid4()})
        unknown = known.model_copy(update={'observation_id':uuid4(),'bssid':'02:00:00:00:00:02'})
        with c.app.state.storage.session() as db:
            assert db.scalar(select(ScientificAccessPoint.ap_id)) is None
            ScanRepository(db).create(clone)
            ObservationRepository(db).add_many(scan_id,[known,unknown])
        c.app.state.scanner._on_scan_complete(scan_id)
        results = c.get('/api/v1/experimental-results',headers=HEADERS).json()
        assert results['total'] == 1
        assert results['items'][0]['analysis']['observation_id'] == str(known.observation_id)
        assert results['items'][0]['analysis']['scientific_approved'] is False
    with signed_admin_client(admin) as c:
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json()['automatic'] is True
        assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['items'][0]['analysis']['observation_id'] == oid
        assert c.post(BASE+'/publication',headers=HEADERS,json={'enabled':False}).json() == {'enabled':False,'authorized_count':0}
    with TestClient(api.create_app(user)) as c:
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json() == {'available':False,'automatic':False,'shared':False}
        assert c.get('/api/v1/experimental-results',headers=HEADERS).json()['total'] == 1


def test_publication_fail_closed(tmp_path, monkeypatch):
    policy, settings = config(tmp_path, monkeypatch)
    calls = []
    def reject(path):
        calls.append(path)
        raise ExperimentalModelError('EXPERIMENTAL_ARTIFACT_DIGEST_MISMATCH')
    monkeypatch.setattr(api,'load_experimental_model',reject)
    policy.write_text('{bad json')
    with TestClient(api.create_app(settings('invalid'))) as c:
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json()['available'] is False
    assert not calls
    publication.write_policy(str(policy),frozenset({publication.identity('fixture','02:00:00:00:00:01')}))
    with TestClient(api.create_app(settings('invalid-model'))) as c:
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json()['automatic'] is False
    assert len(calls) == 1
    monkeypatch.setenv('ETD_APP_ENV','production')
    with TestClient(api.create_app(settings('production'))) as c:
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).status_code == 403
    assert len(calls) == 1


def test_revocation_in_running_profile(tmp_path, monkeypatch):
    policy, settings = config(tmp_path, monkeypatch)
    publication.write_policy(str(policy),frozenset({publication.identity('fixture','02:00:00:00:00:01')}))
    monkeypatch.setattr(api,'load_experimental_model',lambda _:synthetic_model())
    with TestClient(api.create_app(settings('user'))) as c:
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json()['automatic'] is True
        publication.write_policy(str(policy),frozenset())
        assert c.get('/api/v1/experimental-runtime',headers=HEADERS).json() == {'available':False,'automatic':False,'shared':False}
