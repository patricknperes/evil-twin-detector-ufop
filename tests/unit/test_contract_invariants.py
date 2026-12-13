"""Prepared unit tests. Run in the integrated validation stage, not Fase 00."""

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from pydantic import ValidationError

from evil_twin_contracts.models import DetectionResult, FeatureVector, WifiObservation


def observation(**overrides):
    base = {
        "observation_id": uuid4(),
        "scan_id": uuid4(),
        "captured_at_utc": datetime.now(timezone.utc),
        "platform": "WINDOWS",
        "collector_version": "test-version",
        "interface_id": "test-adapter",
        "ssid": "laboratorio",
        "bssid": "AA:BB:CC:DD:EE:FF",
        "signal_dbm": None,
        "channel": None,
        "frequency_mhz": None,
        "security_protocol": None,
        "authentication_type": None,
        "cipher": None,
        "is_connected": None,
        "is_cached": None,
        "availability_flags": {
            key: "UNAVAILABLE_BY_COLLECTOR" for key in (
                "signal_dbm", "channel", "frequency_mhz", "security_protocol",
                "authentication_type", "cipher", "is_connected", "is_cached",
            )
        },
    }
    base.update(overrides)
    return WifiObservation(**base)


def test_null_wifi_field_needs_explicit_reason():
    with pytest.raises(ValidationError):
        observation(availability_flags={})


def test_wifi_observation_preserves_unavailable_metadata():
    assert observation().signal_dbm is None


def test_null_feature_needs_reason():
    with pytest.raises(ValidationError):
        FeatureVector(
            observation_id=uuid4(), reference_id=uuid4(),
            feature_schema_version="1", eligibility="INSUFFICIENT_CONTEXT",
            values={"signal": None}, missing_reasons={},
        )


def test_ineligible_detection_never_has_score():
    with pytest.raises(ValidationError):
        DetectionResult(
            analysis_id=uuid4(), observation_id=uuid4(), reference_id=None,
            analyzed_at_utc=datetime.now(timezone.utc), origin="LIVE_SCAN",
            status="CONTEXTO_INSUFICIENTE", eligibility="INSUFFICIENT_CONTEXT",
            anomaly_score=0.5, threshold=None, model_id=None, model_version=None,
            artifact_sha256=None, feature_values={}, evidence_codes=[],
            explanation="Referência não disponível", processing_ms=None,
        )
