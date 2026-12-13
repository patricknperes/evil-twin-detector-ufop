"""Shared data shapes only; no service, device, or inference implementation lives here."""

from datetime import datetime
from enum import Enum
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid", validate_assignment=True)


class Platform(str, Enum):
    WINDOWS = "WINDOWS"
    LINUX = "LINUX"
    ANDROID = "ANDROID"


class ScanStatus(str, Enum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class DetectionStatus(str, Enum):
    SEM_ANOMALIA = "SEM_ANOMALIA"
    SUSPEITA = "SUSPEITA"
    CONTEXTO_INSUFICIENTE = "CONTEXTO_INSUFICIENTE"
    ERRO = "ERRO"


class EligibilityStatus(str, Enum):
    ELIGIBLE = "ELIGIBLE"
    INSUFFICIENT_CONTEXT = "INSUFFICIENT_CONTEXT"
    INCOMPATIBLE_SCHEMA = "INCOMPATIBLE_SCHEMA"
    MISSING_REQUIRED_FEATURE = "MISSING_REQUIRED_FEATURE"
    COLLECTION_ERROR = "COLLECTION_ERROR"


class UserRole(str, Enum):
    USER = "USER"
    MASTER_ADMIN = "MASTER_ADMIN"


class HistoricalImportStatus(str, Enum):
    PENDING = "PENDING"
    VALIDATING = "VALIDATING"
    PROCESSING = "PROCESSING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


NonNegativeFloat = Annotated[float, Field(ge=0)]
NonNegativeInt = Annotated[int, Field(ge=0)]


class UtcContractModel(ContractModel):
    @field_validator("*", mode="after")
    @classmethod
    def reject_non_utc_datetime(cls, value: Any) -> Any:
        if isinstance(value, datetime) and (
            value.tzinfo is None or value.utcoffset() is None or value.utcoffset().total_seconds() != 0
        ):
            raise ValueError("All datetime values must use an explicit UTC offset")
        return value


class WifiObservation(UtcContractModel):
    observation_id: UUID
    scan_id: UUID
    captured_at_utc: datetime
    platform: Platform
    collector_version: str = Field(min_length=1)
    interface_id: str = Field(min_length=1)
    ssid: str | None
    bssid: str | None
    signal_dbm: float | None
    channel: int | None
    frequency_mhz: int | None
    security_protocol: str | None
    authentication_type: str | None
    cipher: str | None
    is_connected: bool | None
    raw_metadata: dict[str, Any] = Field(default_factory=dict)
    availability_flags: dict[str, str] = Field(default_factory=dict)
    quality_flags: list[str] = Field(default_factory=list)
    is_cached: bool | None = None

    @model_validator(mode="after")
    def require_absence_reasons(self) -> "WifiObservation":
        nullable_fields = (
            "ssid", "bssid", "signal_dbm", "channel", "frequency_mhz",
            "security_protocol", "authentication_type", "cipher", "is_connected", "is_cached",
        )
        missing = [
            name for name in nullable_fields
            if getattr(self, name) is None and not self.availability_flags.get(name)
        ]
        if missing:
            raise ValueError(f"Null Wi-Fi fields require availability_flags: {', '.join(missing)}")
        return self


class ScanSession(UtcContractModel):
    scan_id: UUID
    platform: Platform
    interface_id: str = Field(min_length=1)
    requested_at_utc: datetime
    finished_at_utc: datetime | None
    status: ScanStatus
    source: Literal["MANUAL", "PERIODIC"]
    error_code: str | None
    duration_ms: NonNegativeFloat | None


class TrustedReference(UtcContractModel):
    reference_id: UUID
    version: str = Field(min_length=1)
    context_id: str = Field(min_length=1)
    ssid: str
    allowed_bssids: list[str]
    expected_security: list[str]
    approved_by: str = Field(min_length=1)
    approved_at_utc: datetime
    frozen: bool


class FeatureVector(ContractModel):
    observation_id: UUID
    reference_id: UUID
    feature_schema_version: str = Field(min_length=1)
    eligibility: EligibilityStatus
    values: dict[str, float | None]
    missing_reasons: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="after")
    def require_feature_absence_reasons(self) -> "FeatureVector":
        missing = [key for key, value in self.values.items()
                   if value is None and not self.missing_reasons.get(key)]
        if missing:
            raise ValueError(f"Missing features require reasons: {', '.join(missing)}")
        return self


class ModelManifest(UtcContractModel):
    model_id: str = Field(min_length=1)
    model_version: str = Field(min_length=1)
    algorithm: str = Field(min_length=1)
    feature_schema_version: str = Field(min_length=1)
    dataset_manifest_ids: list[str]
    split_plan_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    model_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    scaler_sha256: str | None = Field(pattern=r"^[a-f0-9]{64}$")
    threshold: float
    greater_score_means_more_anomalous: Literal[True]
    created_at_utc: datetime
    runtime_compatibility: dict[Platform, str]


class DetectionResult(UtcContractModel):
    analysis_id: UUID
    observation_id: UUID
    reference_id: UUID | None
    analyzed_at_utc: datetime
    origin: Literal["LIVE_SCAN", "HISTORICAL_IMPORT", "SCIENTIFIC_EVALUATION"]
    status: DetectionStatus
    eligibility: EligibilityStatus
    anomaly_score: float | None
    threshold: float | None
    model_id: str | None
    model_version: str | None
    artifact_sha256: str | None = Field(pattern=r"^[a-f0-9]{64}$")
    feature_values: dict[str, float | None]
    evidence_codes: list[str]
    explanation: str
    processing_ms: NonNegativeFloat | None

    @model_validator(mode="after")
    def score_must_follow_eligibility(self) -> "DetectionResult":
        if self.eligibility != EligibilityStatus.ELIGIBLE and self.anomaly_score is not None:
            raise ValueError("Ineligible observation cannot have an anomaly score")
        if self.status in (DetectionStatus.SEM_ANOMALIA, DetectionStatus.SUSPEITA):
            if self.eligibility != EligibilityStatus.ELIGIBLE:
                raise ValueError("A classified observation must be eligible")
            if self.anomaly_score is None or self.threshold is None or self.model_version is None:
                raise ValueError("A classified observation requires score, threshold, model version")
        return self


class HistoricalImport(UtcContractModel):
    import_id: UUID
    submitted_by_user_id: UUID
    submitted_at_utc: datetime
    status: HistoricalImportStatus
    original_filename: str
    file_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    format: Literal["CSV", "JSON"]
    field_mapping: dict[str, str]
    model_id: str | None
    model_version: str | None
    processed_count: NonNegativeInt
    rejected_count: NonNegativeInt
    error_code: str | None


class Report(UtcContractModel):
    report_id: UUID
    requested_by_user_id: UUID
    generated_at_utc: datetime
    format: Literal["CSV", "PDF"]
    filters: dict[str, Any]
    source: str
    model_version: str | None
    content_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


class AuditEvent(UtcContractModel):
    event_id: UUID
    occurred_at_utc: datetime
    actor_user_id: UUID | None
    action: str = Field(min_length=1)
    target_id: str | None
    permitted: bool
    reason_code: str | None


CONTRACTS: tuple[type[ContractModel], ...] = (
    WifiObservation,
    ScanSession,
    TrustedReference,
    FeatureVector,
    ModelManifest,
    DetectionResult,
    HistoricalImport,
    Report,
    AuditEvent,
)
