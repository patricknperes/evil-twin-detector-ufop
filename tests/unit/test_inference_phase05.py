"""Prepared for phase-15 execution. All synthetic records remain test-only fixtures."""
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import pytest

from evil_twin_contracts.models import (
    DetectionStatus, EligibilityStatus, Platform, ScanSession, ScanStatus, TrustedReference,
    WifiObservation,
)
from etd_local_api.db import Storage, initialize_data_directory
from etd_local_api.inference import InferenceEngine, ModelGateError, ModelLoader, _extract, evidence_for
from etd_local_api.repositories import (
    AnalysisRepository, ObservationRepository, RecordExists, ReferenceRepository, ScanRepository,
)

UTC_NOW = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)


def observation(scan: ScanSession, *, signal: float | None = -55, ssid='TEST_LAB') -> WifiObservation:
    return WifiObservation(
        observation_id=uuid4(), scan_id=scan.scan_id, captured_at_utc=UTC_NOW,
        platform=scan.platform, collector_version='test-only', interface_id=scan.interface_id,
        ssid=ssid, bssid='02:AA:BB:CC:DD:01', signal_dbm=signal, channel=6,
        frequency_mhz=2437, security_protocol='WPA2', authentication_type='PSK',
        cipher='CCMP', is_connected=False, raw_metadata={},
        availability_flags={'signal_dbm': 'NOT_MEASURED'} if signal is None else {},
        quality_flags=[], is_cached=False,
    )


def create_scan() -> ScanSession:
    return ScanSession(scan_id=uuid4(), platform=Platform.LINUX, interface_id='test-device',
                       requested_at_utc=UTC_NOW, finished_at_utc=UTC_NOW,
                       status=ScanStatus.COMPLETED, source='MANUAL', error_code=None,
                       duration_ms=12.0)


def test_model_absent_is_an_explicit_block(tmp_path: Path):
    loader = ModelLoader(tmp_path)
    assert loader.state.reason_code == 'MODEL_NOT_ACTIVATED'
    assert loader.loaded is None


def test_completed_scan_without_model_persists_inconclusive_once(tmp_path: Path):
    db = Storage(initialize_data_directory(tmp_path))
    try:
        scan = create_scan()
        obs = observation(scan)
        with db.session() as session:
            ScanRepository(session).create(scan)
            ObservationRepository(session).add_many(scan.scan_id, [obs])
        engine = InferenceEngine(db, tmp_path)
        result = engine.analyze_scan(scan.scan_id)
        assert result.recorded == 1
        assert result.model_state.available is False
        assert engine.analyze_scan(scan.scan_id).skipped_existing == 1
        with db.session() as session:
            results, total = AnalysisRepository(session).page(10, 0, scan_id=scan.scan_id)
            assert total == 1
            assert results[0].status is DetectionStatus.CONTEXTO_INSUFICIENTE
            assert results[0].eligibility is EligibilityStatus.INSUFFICIENT_CONTEXT
            assert results[0].anomaly_score is None
            assert results[0].model_version is None
            assert 'MODEL_NOT_ACTIVATED' in results[0].evidence_codes
    finally:
        db.close()


def test_only_explicit_frozen_references_are_active(tmp_path: Path):
    db = Storage(initialize_data_directory(tmp_path))
    try:
        ref = TrustedReference(reference_id=uuid4(), context_id='LINUX:test-device', version='v1',
                               ssid='TEST_LAB', allowed_bssids=['02:AA:BB:CC:DD:01'],
                               expected_security=['WPA2'], approved_by='local-test-operator',
                               approved_at_utc=UTC_NOW, frozen=True)
        with db.session() as session:
            repo = ReferenceRepository(session)
            assert repo.active_for(ref.context_id, ref.ssid) is None
            repo.approve_local(ref, 'local-test-operator')
            assert repo.active_for(ref.context_id, ref.ssid).reference_id == ref.reference_id
            with pytest.raises(RecordExists):
                repo.approve_local(ref.model_copy(update={'reference_id': uuid4()}), 'local-test-operator')
            repo.revoke_local(ref.reference_id, 'local-test-operator')
            assert repo.active_for(ref.context_id, ref.ssid) is None
    finally:
        db.close()


def test_evidence_not_equated_to_attack():
    ref = TrustedReference(reference_id=uuid4(), context_id='LINUX:test-device', version='v1',
                           ssid='TEST_LAB', allowed_bssids=['02:AA:BB:CC:DD:02'],
                           expected_security=['WPA3'], approved_by='test-operator',
                           approved_at_utc=UTC_NOW, frozen=True)
    obs = observation(create_scan())
    assert evidence_for(obs, ref) == ['BSSID_NOT_IN_APPROVED_REFERENCE',
                                     'SECURITY_DIFFERS_FROM_APPROVED_REFERENCE']
    assert evidence_for(obs, None) == ['UNKNOWN_NETWORK']


def test_scanner_quality_and_missing_field_do_not_impute(tmp_path: Path):
    class StubRelease:
        profile = 'radio_frequency_v1'
        feature_names = ('rssi_dbm', 'channel', 'frequency_mhz')
    scan = create_scan()
    obs = observation(scan, signal=None)
    values, missing, status = _extract(obs, [obs], StubRelease(), atomic_verified=True)
    assert status is EligibilityStatus.MISSING_REQUIRED_FEATURE
    assert values['rssi_dbm'] is None
    assert missing['rssi_dbm'] == 'NOT_MEASURED'


def test_manifest_missing_refuses_model_before_pickle(tmp_path: Path):
    from etd_local_api.inference import validate_release_for_promotion
    release = tmp_path / 'release'
    release.mkdir()
    with pytest.raises(ModelGateError) as exc:
        validate_release_for_promotion(release, '0' * 64)
    assert exc.value.code == 'UNSAFE_RELEASE_PATH'


def test_ineligible_scans_are_not_analyzed(tmp_path: Path):
    db = Storage(initialize_data_directory(tmp_path))
    try:
        scan = create_scan().model_copy(update={'status': ScanStatus.RUNNING, 'finished_at_utc': None})
        with db.session() as session:
            ScanRepository(session).create(scan)
        with pytest.raises(ValueError, match='SCAN_NOT_COMPLETED'):
            InferenceEngine(db, tmp_path).analyze_scan(scan.scan_id)
    finally:
        db.close()


def test_windows_fresh_entries_do_not_unlock_atomic_context():
    from etd_local_api.inference import _atomic_context_verified
    obs = observation(create_scan()).model_copy(update={'platform': Platform.WINDOWS,
        'raw_metadata': {'bss_freshness_evidence': 'BSS_HOST_TIMESTAMP_IN_SCAN_WINDOW'}})
    assert obs.is_cached is False
    assert not _atomic_context_verified([obs])
    assert not _atomic_context_verified([])
