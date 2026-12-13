"""Prepared protected API tests for final validation; not executed during Fase 05."""
from pathlib import Path

from fastapi.testclient import TestClient

from etd_local_api.api import create_app
from etd_local_api.settings import Settings


def test_model_block_reason_is_visible_only_to_local_authenticated_client(tmp_path: Path, signed_admin_client):
    settings = Settings(host='127.0.0.1', port=65530, token='x' * 48, data_dir=tmp_path)
    with signed_admin_client(settings) as client:
        denied = client.get('/api/v1/model/active')
        assert denied.status_code == 401
        headers = {'x-etd-runtime-key': settings.token}
        model = client.get('/api/v1/model/active', headers=headers)
        assert model.status_code == 200
        assert model.json()['available'] is False
        assert model.json()['reason_code'] == 'MODEL_NOT_ACTIVATED'
        analyses = client.get('/api/v1/analyses', headers=headers)
        assert analyses.status_code == 200
        assert analyses.json()['total'] == 0
        assert client.get('/api/v1/analyses/11111111-1111-4111-8111-111111111111',
                          headers=headers).status_code == 404
        assert client.post('/api/v1/analysis/scans/11111111-1111-4111-8111-111111111111',
                           headers=headers, json={}).status_code == 404
