"""Prepared contract tests for strict stable response shapes."""

from pydantic import ValidationError
import pytest

from etd_local_api.api import HealthResponse, RuntimeStatus


def test_health_has_no_extra_fields():
    with pytest.raises(ValidationError):
        HealthResponse(status="ok", api_version=1, database="ready", schema_revision="r1", secret="leak")


def test_runtime_stages_are_explicit():
    status = RuntimeStatus(
        service_version="test", api_version=1, database="ready", schema_revision="0001_initial",
        scans_total=0, observations_total=0, scanner_available=False, model_available=False,
    )
    assert status.model_dump()["scanner_available"] is False
