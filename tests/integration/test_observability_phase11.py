"""Prepared API, CSV/PDF and security cases; execute only during Phase 15."""
import base64
import hashlib
from pathlib import Path

from fastapi.testclient import TestClient

from etd_local_api.api import create_app
from etd_local_api.settings import Settings


def test_empty_metrics_and_reports_are_honest_and_private(tmp_path: Path, signed_admin_client):
    settings=Settings(host='127.0.0.1',port=65011,token='x'*48,data_dir=tmp_path)
    with signed_admin_client(settings) as client:
        endpoint='/api/v1/observability/overview'
        assert client.get(endpoint).status_code == 401
        headers={'x-etd-runtime-key':settings.token}
        result=client.get(endpoint,headers=headers)
        assert result.status_code == 200
        assert result.json()['analysis_count'] == 0
        assert result.json()['mean_inference_ms'] is None
        assert result.json()['coverage_ratio'] is None
        assert client.get('/api/v1/observability/alerts',headers=headers).json()['total'] == 0
        assert client.get('/api/v1/observability/performance',headers=headers).json()['total'] == 0
        report=client.post('/api/v1/reports/export',headers=headers,
                           json={'source':'ANALYSES','format':'CSV'}).json()
        payload=base64.b64decode(report['content_base64'])
        assert hashlib.sha256(payload).hexdigest()==report['sha256']
        assert report['total_records']==0
        assert b'ataque' in payload.lower()
        assert client.post('/api/v1/reports/export',headers=headers,
                           json={'source':'SCIENTIFIC','format':'PDF'}).status_code == 409


def test_alert_preference_update_does_not_allow_os_notifications(tmp_path: Path, signed_admin_client):
    settings=Settings(host='127.0.0.1',port=65012,token='x'*48,data_dir=tmp_path)
    with signed_admin_client(settings) as client:
        headers={'x-etd-runtime-key':settings.token}
        assert client.put('/api/v1/observability/alert-policy',headers=headers,
                          json={'enabled':True,'cooldown_seconds':2,'channel':'IN_APP'}).status_code == 422
        assert client.put('/api/v1/observability/alert-policy',headers=headers,
                          json={'enabled':True,'cooldown_seconds':1800,'channel':'OS_NOTIFICATION'}).status_code == 422
        assert client.post('/api/v1/reports/export',headers=headers,json={
            'source':'NETWORKS','format':'CSV','mask_identifiers':False}).status_code == 422
        assert client.get('/api/v1/observability/evidence/00000000-0000-4000-8000-000000000001',
                          headers=headers).status_code == 404
