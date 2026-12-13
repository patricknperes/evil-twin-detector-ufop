"""Integration tests prepared only; integrated suite is reserved for Fase 15."""

from contextlib import contextmanager
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from evil_twin_contracts.models import ScanSession
from etd_local_api.api import create_app
from etd_local_api.settings import Settings

SECRET = "test-fixture-secret-" + "a" * 48


@pytest.fixture
def client(tmp_path):
    settings = Settings(host="127.0.0.1", port=58434, token=SECRET, data_dir=tmp_path / "private")
    with TestClient(create_app(settings)) as api:
        yield api


def headers():
    return {"x-etd-runtime-key": SECRET}


def test_every_route_requires_local_secret(client):
    assert client.get("/health").status_code == 401
    assert client.get("/api/v1/runtime/status").status_code == 401
    response = client.get("/health", headers={"x-etd-runtime-key": "invalid"})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "ACCESS_DENIED"
    assert "runtime" not in response.text.lower()


def test_health_and_real_empty_history(client):
    response = client.get("/health", headers=headers())
    assert response.status_code == 200
    assert response.json()["schema_revision"] == "0008_experimental_results"
    status = client.get("/api/v1/runtime/status", headers=headers()).json()
    assert status["scans_total"] == 0
    assert status["observations_total"] == 0
    assert isinstance(status["scanner_available"], bool)
    assert status["model_available"] is False


def test_cannot_omit_required_wifi_metadata(client):
    scan = ScanSession(
        scan_id=uuid4(), platform="WINDOWS", interface_id="fixture-device",
        requested_at_utc=datetime.now(timezone.utc), finished_at_utc=None,
        status="COMPLETED", source="MANUAL", error_code=None, duration_ms=10,
    )
    added = client.post("/api/v1/internal/scans", json=scan.model_dump(mode="json"), headers=headers())
    assert added.status_code == 201
    bad_wifi = dict(
        observation_id=str(uuid4()), scan_id=str(scan.scan_id),
        captured_at_utc=datetime.now(timezone.utc).isoformat(),
        platform="WINDOWS", collector_version="test", interface_id="fixture-device",
        ssid=None, bssid=None, signal_dbm=None, channel=None, frequency_mhz=None,
        security_protocol=None, authentication_type=None, cipher=None, is_connected=None,
        raw_metadata={}, availability_flags={}, quality_flags=[], is_cached=None,
    )
    invalid = client.post(
        f"/api/v1/internal/scans/{scan.scan_id}/observations", json=[bad_wifi], headers=headers(),
    )
    assert invalid.status_code == 422
    assert "fixture" not in invalid.text.lower()
    assert invalid.json()["error"]["code"] == "INVALID_INPUT"
    page = client.get("/api/v1/scans?limit=10&offset=0", headers=headers()).json()
    assert page["total"] == 1
    assert page["items"][0]["scan_id"] == str(scan.scan_id)


def test_pagination_validation_hides_bad_input(client):
    response = client.get("/api/v1/scans?limit=1000", headers=headers())
    assert response.status_code == 422
    assert "request_id" in response.json()["error"]
