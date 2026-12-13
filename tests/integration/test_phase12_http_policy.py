"""Prepared integration cases. Not invoked until the final validation phase."""
from fastapi.testclient import TestClient

from etd_local_api.api import create_app
from etd_local_api.settings import Settings
from etd_local_api.request_security import MAX_JSON_BYTES

SECRET='test-fixture-phase12-'+'q'*52


def app_client(tmp_path):
    return TestClient(create_app(Settings(host='127.0.0.1',port=49874,token=SECRET,
                                      data_dir=tmp_path/'private-account')))


def test_missing_runtime_key_does_not_expose_error_details(tmp_path):
    with app_client(tmp_path) as client:
        response=client.get('/api/v1/runtime/status')
        assert response.status_code==401
        assert response.json()['error']['code']=='ACCESS_DENIED'
        assert SECRET not in response.text
        assert response.headers['cache-control']=='no-store'
        assert response.headers['referrer-policy']=='no-referrer'
        assert response.headers['x-frame-options']=='DENY'


def test_authenticated_oversized_payload_is_denied_before_parsing(tmp_path):
    with app_client(tmp_path) as client:
        response=client.post('/api/v1/internal/scans',headers={
            'x-etd-runtime-key':SECRET,'content-type':'application/json'},
            content=b'X'*(MAX_JSON_BYTES+1))
        assert response.status_code==413
        assert response.json()['error']['code']=='REQUEST_TOO_LARGE'
        assert SECRET not in response.text


def test_valid_health_remains_accessible_with_secret(tmp_path):
    with app_client(tmp_path) as client:
        response=client.get('/health',headers={'x-etd-runtime-key':SECRET})
        assert response.status_code==200
        assert response.json()['database']=='ready'
