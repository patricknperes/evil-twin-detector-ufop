"""Persistence tables, separate from public Pydantic contracts."""

from sqlalchemy import JSON, BigInteger, Boolean, CheckConstraint, Float, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class LocalScan(Base):
    __tablename__ = "local_scan"

    scan_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    platform: Mapped[str] = mapped_column(String(12), nullable=False)
    interface_id: Mapped[str] = mapped_column(Text, nullable=False)
    requested_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    finished_at_utc: Mapped[str | None] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    source: Mapped[str] = mapped_column(String(12), nullable=False)
    error_code: Mapped[str | None] = mapped_column(String(64))
    duration_ms: Mapped[float | None] = mapped_column(Float)

    __table_args__ = (
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="scan_duration_nonnegative"),
        Index("ix_scan_requested", "requested_at_utc"),
        Index("ix_scan_status", "status"),
        Index("ix_scan_status_requested", "status", "requested_at_utc"),
    )


class WifiObservationRow(Base):
    __tablename__ = "wifi_observation"

    observation_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    scan_id: Mapped[str] = mapped_column(String(36), ForeignKey("local_scan.scan_id", ondelete="CASCADE"), nullable=False)
    captured_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    platform: Mapped[str] = mapped_column(String(12), nullable=False)
    collector_version: Mapped[str] = mapped_column(String(100), nullable=False)
    interface_id: Mapped[str] = mapped_column(Text, nullable=False)
    ssid: Mapped[str | None] = mapped_column(Text)
    bssid: Mapped[str | None] = mapped_column(String(32))
    signal_dbm: Mapped[float | None] = mapped_column(Float)
    channel: Mapped[int | None] = mapped_column(Integer)
    frequency_mhz: Mapped[int | None] = mapped_column(Integer)
    security_protocol: Mapped[str | None] = mapped_column(String(100))
    authentication_type: Mapped[str | None] = mapped_column(String(100))
    cipher: Mapped[str | None] = mapped_column(String(100))
    is_connected: Mapped[bool | None] = mapped_column(Boolean)
    raw_metadata: Mapped[dict] = mapped_column(JSON, nullable=False)
    availability_flags: Mapped[dict] = mapped_column(JSON, nullable=False)
    quality_flags: Mapped[list] = mapped_column(JSON, nullable=False)
    is_cached: Mapped[bool | None] = mapped_column(Boolean)

    __table_args__ = (
        Index("ix_wifi_observation_scan", "scan_id"),
        Index("ix_wifi_observation_time", "captured_at_utc"),
        Index("ix_wifi_observation_bssid", "bssid"),
        Index("ix_wifi_ssid_captured", "ssid", "captured_at_utc"),
        Index("ix_wifi_security_captured", "security_protocol", "captured_at_utc"),
    )


class TrustedNetworkReference(Base):
    __tablename__ = "trusted_network_reference"

    reference_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    version: Mapped[str] = mapped_column(String(80), nullable=False)
    context_id: Mapped[str] = mapped_column(Text, nullable=False)
    ssid: Mapped[str] = mapped_column(Text, nullable=False)
    allowed_bssids: Mapped[list] = mapped_column(JSON, nullable=False)
    expected_security: Mapped[list] = mapped_column(JSON, nullable=False)
    approved_by: Mapped[str] = mapped_column(Text, nullable=False)
    approved_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    frozen: Mapped[bool] = mapped_column(Boolean, nullable=False)

    __table_args__ = (Index("ix_reference_context", "context_id", "version"),
                      Index("ix_reference_context_ssid", "context_id", "ssid", "approved_at_utc"))


class AnalysisResultRow(Base):
    __tablename__ = "analysis_result"

    analysis_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    observation_id: Mapped[str] = mapped_column(String(36), ForeignKey("wifi_observation.observation_id", ondelete="CASCADE"), nullable=False)
    reference_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("trusted_network_reference.reference_id", ondelete="RESTRICT"))
    analyzed_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    origin: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    eligibility: Mapped[str] = mapped_column(String(32), nullable=False)
    anomaly_score: Mapped[float | None] = mapped_column(Float)
    threshold: Mapped[float | None] = mapped_column(Float)
    model_id: Mapped[str | None] = mapped_column(String(160))
    model_version: Mapped[str | None] = mapped_column(String(160))
    artifact_sha256: Mapped[str | None] = mapped_column(String(64))
    feature_values: Mapped[dict] = mapped_column(JSON, nullable=False)
    evidence_codes: Mapped[list] = mapped_column(JSON, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    processing_ms: Mapped[float | None] = mapped_column(Float)

    __table_args__ = (
        Index("ix_analysis_observation", "observation_id"),
        Index("ix_analysis_time", "analyzed_at_utc"),
        Index("ix_analysis_model", "model_version"),
        Index("ix_analysis_status", "status", "analyzed_at_utc"),
        Index("uq_live_observation_analysis", "observation_id", "origin", unique=True,
              sqlite_where=text("origin = 'LIVE_SCAN'")),
        CheckConstraint("processing_ms IS NULL OR processing_ms >= 0", name="analysis_processing_nonnegative"),
    )


class DeviceSetting(Base):
    __tablename__ = "device_setting"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, nullable=False)
    updated_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)


class ReferenceApprovalEvent(Base):
    __tablename__ = "reference_approval_event"

    event_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    reference_id: Mapped[str] = mapped_column(String(36), ForeignKey("trusted_network_reference.reference_id", ondelete="RESTRICT"), nullable=False)
    action: Mapped[str] = mapped_column(String(20), nullable=False)
    occurred_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    actor: Mapped[str] = mapped_column(Text, nullable=False)
    reason_code: Mapped[str] = mapped_column(String(64), nullable=False)

    __table_args__ = (Index("ix_reference_event_lookup", "reference_id", "occurred_at_utc"),)


class HistoricalImportJobRow(Base):
    __tablename__ = 'historical_import_job'

    import_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    actor_user_id: Mapped[str] = mapped_column(String(36), nullable=False)
    created_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    started_at_utc: Mapped[str | None] = mapped_column(String(40))
    finished_at_utc: Mapped[str | None] = mapped_column(String(40))
    original_filename: Mapped[str] = mapped_column(String(200), nullable=False)
    format: Mapped[str] = mapped_column(String(4), nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    file_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    storage_name: Mapped[str] = mapped_column(String(64), nullable=False)
    column_names: Mapped[list] = mapped_column(JSON, nullable=False)
    source_rows: Mapped[int] = mapped_column(Integer, nullable=False)
    field_mapping: Mapped[dict] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    reference_id: Mapped[str | None] = mapped_column(String(36))
    model_version: Mapped[str | None] = mapped_column(String(160))
    artifact_sha256: Mapped[str | None] = mapped_column(String(64))
    feature_schema_version: Mapped[str | None] = mapped_column(String(160))
    processed_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    invalid_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    normal_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    suspicious_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    inconclusive_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    error_code: Mapped[str | None] = mapped_column(String(80))
    __table_args__ = (
        Index('ix_import_actor_created', 'actor_user_id','created_at_utc'),
        Index('ix_import_status', 'status','created_at_utc'),
    )


class HistoricalImportResultRow(Base):
    __tablename__ = 'historical_import_result'

    import_id: Mapped[str] = mapped_column(String(36), ForeignKey('historical_import_job.import_id', ondelete='CASCADE'), primary_key=True)
    source_line: Mapped[int] = mapped_column(Integer, primary_key=True)
    captured_at_utc: Mapped[str | None] = mapped_column(String(40))
    ssid: Mapped[str | None] = mapped_column(Text)
    bssid: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    reason_code: Mapped[str | None] = mapped_column(String(80))
    eligibility: Mapped[str | None] = mapped_column(String(40))
    score: Mapped[float | None] = mapped_column(Float)
    threshold: Mapped[float | None] = mapped_column(Float)
    reference_id: Mapped[str | None] = mapped_column(String(36))
    model_version: Mapped[str | None] = mapped_column(String(160))
    artifact_sha256: Mapped[str | None] = mapped_column(String(64))
    evidence_codes: Mapped[list] = mapped_column(JSON, nullable=False)
    processing_ms: Mapped[float | None] = mapped_column(Float)
    feature_duration_ms: Mapped[float | None] = mapped_column(Float)
    inference_duration_ms: Mapped[float | None] = mapped_column(Float)
    __table_args__ = (
        Index('ix_import_result_status', 'import_id','status','source_line'),
    )


class ScanPerformanceRow(Base):
    __tablename__ = "scan_performance"
    scan_id: Mapped[str] = mapped_column(String(36), ForeignKey("local_scan.scan_id", ondelete="CASCADE"), primary_key=True)
    normalized_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    scan_duration_ms: Mapped[float | None] = mapped_column(Float)
    normalize_duration_ms: Mapped[float | None] = mapped_column(Float)
    persistence_duration_ms: Mapped[float | None] = mapped_column(Float)
    analysis_duration_ms: Mapped[float | None] = mapped_column(Float)
    end_to_end_ms: Mapped[float | None] = mapped_column(Float)
    process_cpu_delta_ms: Mapped[float | None] = mapped_column(Float)
    memory_rss_bytes: Mapped[int | None] = mapped_column(BigInteger)
    memory_reason_code: Mapped[str | None] = mapped_column(String(80))
    observation_count: Mapped[int] = mapped_column(Integer, nullable=False)
    eligible_count: Mapped[int | None] = mapped_column(Integer)
    metric_version: Mapped[str] = mapped_column(String(16), nullable=False, default="phase11")


class AnalysisPerformanceRow(Base):
    __tablename__ = "analysis_performance"
    analysis_id: Mapped[str] = mapped_column(String(36), ForeignKey("analysis_result.analysis_id", ondelete="CASCADE"), primary_key=True)
    feature_duration_ms: Mapped[float | None] = mapped_column(Float)
    inference_duration_ms: Mapped[float | None] = mapped_column(Float)
    metric_version: Mapped[str] = mapped_column(String(16), nullable=False, default="phase11")


class AlertEventRow(Base):
    __tablename__ = "alert_event"
    alert_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    analysis_id: Mapped[str] = mapped_column(String(36), ForeignKey("analysis_result.analysis_id", ondelete="CASCADE"), unique=True, nullable=False)
    observation_id: Mapped[str] = mapped_column(String(36), ForeignKey("wifi_observation.observation_id", ondelete="CASCADE"), nullable=False)
    dedup_key: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    state: Mapped[str] = mapped_column(String(20), nullable=False)
    acknowledged_at_utc: Mapped[str | None] = mapped_column(String(40))
    model_version: Mapped[str] = mapped_column(String(160), nullable=False)
    reference_id: Mapped[str] = mapped_column(String(36), nullable=False)
    evidence_codes: Mapped[list] = mapped_column(JSON, nullable=False)

    __table_args__ = (
        Index("ix_alert_created", "created_at_utc", "alert_id"),
        Index("ix_alert_dedup", "dedup_key", "created_at_utc"),
        Index("ix_alert_state", "state", "created_at_utc"),
    )


class ScientificEnvironment(Base):
    __tablename__ = 'scientific_environment'
    environment_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    created_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)


class ScientificAccessPoint(Base):
    __tablename__ = 'scientific_access_point'
    ap_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    environment_id: Mapped[str] = mapped_column(ForeignKey('scientific_environment.environment_id', ondelete='RESTRICT'), nullable=False)
    label: Mapped[str] = mapped_column(String(100), nullable=False)
    ssid: Mapped[str] = mapped_column(Text, nullable=False)
    bssid: Mapped[str] = mapped_column(String(17), nullable=False)
    authorization_note: Mapped[str] = mapped_column(Text, nullable=False)
    created_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    __table_args__ = (Index('uq_science_ap_identity', 'environment_id', 'ssid', 'bssid', unique=True),)


class ScientificSession(Base):
    __tablename__ = 'scientific_session'
    session_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    ap_id: Mapped[str] = mapped_column(ForeignKey('scientific_access_point.ap_id', ondelete='RESTRICT'), nullable=False)
    label: Mapped[str] = mapped_column(String(100), nullable=False)
    condition: Mapped[str] = mapped_column(Text, nullable=False)
    platform: Mapped[str] = mapped_column(String(12), nullable=False)
    interface_id: Mapped[str] = mapped_column(String(128), nullable=False)
    target_scans: Mapped[int] = mapped_column(Integer, nullable=False)
    planned_interval_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    purpose: Mapped[str] = mapped_column(String(24), nullable=False, server_default='LEGACY_UNCLASSIFIED')
    started_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    ended_at_utc: Mapped[str | None] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    snapshot: Mapped[dict | None] = mapped_column(JSON)
    __table_args__ = (
        CheckConstraint("status IN ('ACTIVE','FINISHED','CANCELLED')", name='ck_science_status'),
        CheckConstraint("purpose IN ('PILOT','NORMAL_CAMPAIGN','CONTROLLED_LAB','LEGACY_UNCLASSIFIED')", name='ck_science_purpose'),
        CheckConstraint('target_scans BETWEEN 1 AND 1000', name='ck_science_target'),
        CheckConstraint('planned_interval_seconds BETWEEN 120 AND 86400', name='ck_science_interval'),
        Index('uq_science_active', 'status', unique=True, sqlite_where=text("status = 'ACTIVE'")),
        Index('ix_science_session_ap', 'ap_id', 'started_at_utc'),
    )


class ExperimentalResultRow(Base):
    __tablename__ = 'experimental_result'
    observation_id: Mapped[str] = mapped_column(String(36), ForeignKey('wifi_observation.observation_id', ondelete='CASCADE'), primary_key=True)
    model_version: Mapped[str] = mapped_column(String(32), primary_key=True)
    analyzed_at_utc: Mapped[str] = mapped_column(String(40), nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)
    __table_args__ = (Index('ix_experimental_result_time', 'analyzed_at_utc'),)
