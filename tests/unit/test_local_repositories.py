"""Prepared for Fase 15: independent database, never application production data."""

from datetime import datetime, timezone
from uuid import uuid4

import pytest

from evil_twin_contracts.models import DetectionResult, ScanSession, TrustedReference, WifiObservation
from etd_local_api.db import Storage, initialize_data_directory
from etd_local_api.repositories import (
    AnalysisRepository, ObservationRepository, RecordExists, ReferenceRepository,
    RelatedRecordMissing, ScanRepository,
)


def sample_scan(scan_id=None):
    return ScanSession(
        scan_id=scan_id or uuid4(), platform="WINDOWS", interface_id="fixture-interface",
        requested_at_utc=datetime.now(timezone.utc), finished_at_utc=None,
        status="COMPLETED", source="MANUAL", error_code=None, duration_ms=35,
    )


def sample_wifi(scan):
    return WifiObservation(
        observation_id=uuid4(), scan_id=scan.scan_id,
        captured_at_utc=datetime.now(timezone.utc), platform=scan.platform,
        collector_version="fixture", interface_id=scan.interface_id,
        ssid="fixture-network", bssid="AA:BB:CC:DD:EE:FF",
        signal_dbm=-51, channel=6, frequency_mhz=2437, security_protocol="WPA2",
        authentication_type="PSK", cipher="CCMP", is_connected=False,
        raw_metadata={}, availability_flags={}, quality_flags=[], is_cached=False,
    )


def test_migrations_and_scan_persist_across_storage_instances(tmp_path):
    filename = initialize_data_directory(tmp_path / "data")
    storage = Storage(filename)
    try:
        scan = sample_scan()
        with storage.session() as db:
            assert ScanRepository(db).create(scan) == scan
            with pytest.raises(RecordExists):
                ScanRepository(db).create(scan)
            assert ScanRepository(db).get(scan.scan_id) == scan
    finally:
        storage.close()
    reopened = Storage(filename)
    try:
        assert reopened.revision == "0008_experimental_results"
        with reopened.session() as db:
            assert ScanRepository(db).get(scan.scan_id) == scan
    finally:
        reopened.close()


def test_observations_are_isolated_and_transactional(tmp_path):
    storage = Storage(initialize_data_directory(tmp_path / "data"))
    try:
        scan = sample_scan()
        other = sample_scan()
        observation = sample_wifi(scan)
        with storage.session() as db:
            scans = ScanRepository(db)
            scans.create(scan)
            scans.create(other)
            observations = ObservationRepository(db)
            assert observations.add_many(scan.scan_id, [observation]) == 1
            page, total = observations.page(scan_id=scan.scan_id)
            assert page == [observation] and total == 1
            _, total_other = observations.page(scan_id=other.scan_id)
            assert total_other == 0
            with pytest.raises(RecordExists):
                observations.add_many(scan.scan_id, [observation])
            with pytest.raises(RelatedRecordMissing):
                observations.add_many(uuid4(), [observation])
    finally:
        storage.close()


def test_analyses_preserve_insufficient_context_and_reference(tmp_path):
    storage = Storage(initialize_data_directory(tmp_path / "data"))
    try:
        scan = sample_scan()
        observation = sample_wifi(scan)
        reference = TrustedReference(
            reference_id=uuid4(), version="fixture-v1", context_id="fixture",
            ssid="fixture-network", allowed_bssids=["AA:BB:CC:DD:EE:FF"],
            expected_security=["WPA2"], approved_by="fixture-actor",
            approved_at_utc=datetime.now(timezone.utc), frozen=True,
        )
        result = DetectionResult(
            analysis_id=uuid4(), observation_id=observation.observation_id,
            reference_id=reference.reference_id, analyzed_at_utc=datetime.now(timezone.utc),
            origin="LIVE_SCAN", status="CONTEXTO_INSUFICIENTE", eligibility="INSUFFICIENT_CONTEXT",
            anomaly_score=None, threshold=None, model_id=None, model_version=None,
            artifact_sha256=None, feature_values={}, evidence_codes=[],
            explanation="Fixture without trained model", processing_ms=None,
        )
        with storage.session() as db:
            ScanRepository(db).create(scan)
            ObservationRepository(db).add_many(scan.scan_id, [observation])
            ReferenceRepository(db).add(reference)
            assert AnalysisRepository(db).add(result) == result
            assert AnalysisRepository(db).get(result.analysis_id) == result
    finally:
        storage.close()
