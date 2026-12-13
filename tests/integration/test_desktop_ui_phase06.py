"""Prepared API filters, privacy settings and cleanup checks; NOT run before final validation."""
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
from evil_twin_contracts.models import ScanSession, WifiObservation
from etd_local_api.api import create_app
from etd_local_api.repositories import ObservationRepository, ScanRepository
from etd_local_api.settings import Settings


def test_ui_empty_state_filters_and_authentication(tmp_path: Path):
    settings = Settings(host="127.0.0.1", port=65001, token="k" * 48, data_dir=tmp_path)
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/v1/ui/dashboard").status_code == 401
        headers = {"x-etd-runtime-key": settings.token}
        summary = client.get("/api/v1/ui/dashboard", headers=headers)
        assert summary.status_code == 200
        assert summary.json()["observations_total"] == 0
        for endpoint in ["/api/v1/ui/networks", "/api/v1/ui/scans", "/api/v1/ui/analyses"]:
            result = client.get(endpoint, headers=headers)
            assert result.status_code == 200
            assert result.json()["total"] == 0
            assert result.json()["items"] == []
        assert client.get("/api/v1/ui/networks?date_from=2026-11-30&date_to=2026-11-01", headers=headers).status_code == 422
        assert client.get("/api/v1/ui/networks?status=ATTACK_CONFIRMED", headers=headers).status_code == 422


def test_settings_purge_requires_explicit_confirmation(tmp_path: Path):
    settings = Settings(host="127.0.0.1", port=65002, token="k" * 48, data_dir=tmp_path)
    with TestClient(create_app(settings)) as client:
        headers = {"x-etd-runtime-key": settings.token}
        default = client.get("/api/v1/ui/preferences", headers=headers).json()
        assert default["mask_bssid"] is True
        assert client.put("/api/v1/ui/preferences", headers=headers,
                          json={**default, "manual_retention_days": 0}).status_code == 422
        updated = {**default, "mask_bssid": False, "refresh_seconds": 15}
        assert client.put("/api/v1/ui/preferences", headers=headers, json=updated).status_code == 200
        assert client.get("/api/v1/ui/preferences", headers=headers).json() == updated
        assert client.post("/api/v1/ui/history/purge", headers=headers, json={"confirm": False}).status_code == 422
        assert client.post("/api/v1/ui/history/purge", headers=headers, json={"confirm": True}).json()["deleted_scans"] == 0


def test_network_search_uses_real_persisted_rows(tmp_path: Path):
    settings = Settings(host="127.0.0.1", port=65003, token="k" * 48, data_dir=tmp_path)
    with TestClient(create_app(settings)) as client:
        scan_id = uuid4()
        observation_id = uuid4()
        now = datetime.now(timezone.utc)
        with client.app.state.storage.session() as db:
            ScanRepository(db).create(ScanSession(scan_id=scan_id, platform="WINDOWS", interface_id="wifi0",
                requested_at_utc=now, finished_at_utc=now, status="COMPLETED", source="MANUAL",
                error_code=None, duration_ms=100))
            ObservationRepository(db).add_many(scan_id, [WifiObservation(
                observation_id=observation_id, scan_id=scan_id, captured_at_utc=now,
                platform="WINDOWS", collector_version="test-only", interface_id="wifi0",
                ssid="Laboratorio", bssid="AA:BB:CC:DD:EE:FF", signal_dbm=-50, channel=6,
                frequency_mhz=2437, security_protocol="WPA2", authentication_type="PSK",
                cipher="CCMP", is_connected=False, is_cached=False,
            )])
        headers = {"x-etd-runtime-key": settings.token}
        all_rows = client.get("/api/v1/ui/networks?query=Laboratorio", headers=headers).json()
        assert all_rows["total"] == 1
        assert all_rows["items"][0]["latest_analysis"] is None
        assert client.get("/api/v1/ui/networks?query=Nome_Inexistente", headers=headers).json()["total"] == 0
        assert client.get("/api/v1/ui/networks?security=WPA3", headers=headers).json()["total"] == 0
        assert client.get("/api/v1/ui/networks?status=SEM_ANALISE", headers=headers).json()["total"] == 1
        details = client.get(f"/api/v1/ui/networks/{observation_id}", headers=headers).json()
        assert details["observation"]["ssid"] == "Laboratorio"
        assert details["matching_observations"] == []
        dashboard = client.get("/api/v1/ui/dashboard", headers=headers).json()
        assert dashboard["observations_total"] == 1


def test_scan_search_filters_all_persisted_rows_before_pagination(tmp_path: Path):
    settings = Settings(host="127.0.0.1", port=65004, token="k" * 48, data_dir=tmp_path)
    with TestClient(create_app(settings)) as client:
        headers = {"x-etd-runtime-key": settings.token}
        with client.app.state.storage.session() as db:
            for i in range(13):
                now = datetime(2026, 12, 6, 0, i, tzinfo=timezone.utc)
                ScanRepository(db).create(ScanSession(scan_id=uuid4(), platform="WINDOWS", interface_id="wifi0",
                    requested_at_utc=now, finished_at_utc=now, status="COMPLETED", source="MANUAL" if i<12 else "PERIODIC",
                    error_code=None, duration_ms=100))
        def get(**params):
            result = client.get("/api/v1/ui/scans", headers=headers, params=params)
            assert result.status_code == 200, result.text
            return result.json()
        assert client.get("/api/v1/ui/scans?query=manual").status_code == 401
        first=get(query="manual",limit=10)
        assert first["total"]==12 and len(first["items"])==10
        last=get(query="manual",limit=10,offset=10)
        assert last["total"]==12 and len(last["items"])==2
        assert all(row["source"]=="MANUAL" for row in first["items"]+last["items"])
        assert get(query="automática")["total"]==1
        assert get(query="concluída")["total"]==13
        assert get(query="manual",status="FAILED")["total"]==0
        assert get(query="2026-12-06")["total"]==13
        assert get(query="%_")["total"]==0
        assert get(query="wifi0")["total"]==0
        assert client.get("/api/v1/ui/scans",headers=headers,params={"query":"x"*129}).status_code==422
