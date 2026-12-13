"""Initial private desktop storage, no identity, scanner or model assumptions.

Revision ID: 0001_initial
Revises:
Create Date: 2026-11-22
"""

from alembic import op
import sqlalchemy as sa

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "local_scan",
        sa.Column("scan_id", sa.String(36), primary_key=True),
        sa.Column("platform", sa.String(12), nullable=False),
        sa.Column("interface_id", sa.Text(), nullable=False),
        sa.Column("requested_at_utc", sa.String(40), nullable=False),
        sa.Column("finished_at_utc", sa.String(40)),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("source", sa.String(12), nullable=False),
        sa.Column("error_code", sa.String(64)),
        sa.Column("duration_ms", sa.Float()),
        sa.CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="scan_duration_nonnegative"),
    )
    op.create_index("ix_scan_requested", "local_scan", ["requested_at_utc"])
    op.create_index("ix_scan_status", "local_scan", ["status"])
    op.create_table(
        "wifi_observation",
        sa.Column("observation_id", sa.String(36), primary_key=True),
        sa.Column("scan_id", sa.String(36), sa.ForeignKey("local_scan.scan_id", ondelete="CASCADE"), nullable=False),
        sa.Column("captured_at_utc", sa.String(40), nullable=False),
        sa.Column("platform", sa.String(12), nullable=False),
        sa.Column("collector_version", sa.String(100), nullable=False),
        sa.Column("interface_id", sa.Text(), nullable=False),
        sa.Column("ssid", sa.Text()),
        sa.Column("bssid", sa.String(32)),
        sa.Column("signal_dbm", sa.Float()),
        sa.Column("channel", sa.Integer()),
        sa.Column("frequency_mhz", sa.Integer()),
        sa.Column("security_protocol", sa.String(100)),
        sa.Column("authentication_type", sa.String(100)),
        sa.Column("cipher", sa.String(100)),
        sa.Column("is_connected", sa.Boolean()),
        sa.Column("raw_metadata", sa.JSON(), nullable=False),
        sa.Column("availability_flags", sa.JSON(), nullable=False),
        sa.Column("quality_flags", sa.JSON(), nullable=False),
        sa.Column("is_cached", sa.Boolean()),
    )
    op.create_index("ix_wifi_observation_scan", "wifi_observation", ["scan_id"])
    op.create_index("ix_wifi_observation_time", "wifi_observation", ["captured_at_utc"])
    op.create_index("ix_wifi_observation_bssid", "wifi_observation", ["bssid"])
    op.create_table(
        "trusted_network_reference",
        sa.Column("reference_id", sa.String(36), primary_key=True),
        sa.Column("version", sa.String(80), nullable=False),
        sa.Column("context_id", sa.Text(), nullable=False),
        sa.Column("ssid", sa.Text(), nullable=False),
        sa.Column("allowed_bssids", sa.JSON(), nullable=False),
        sa.Column("expected_security", sa.JSON(), nullable=False),
        sa.Column("approved_by", sa.Text(), nullable=False),
        sa.Column("approved_at_utc", sa.String(40), nullable=False),
        sa.Column("frozen", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_reference_context", "trusted_network_reference", ["context_id", "version"])
    op.create_table(
        "analysis_result",
        sa.Column("analysis_id", sa.String(36), primary_key=True),
        sa.Column("observation_id", sa.String(36), sa.ForeignKey("wifi_observation.observation_id", ondelete="CASCADE"), nullable=False),
        sa.Column("reference_id", sa.String(36), sa.ForeignKey("trusted_network_reference.reference_id", ondelete="RESTRICT")),
        sa.Column("analyzed_at_utc", sa.String(40), nullable=False),
        sa.Column("origin", sa.String(32), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("eligibility", sa.String(32), nullable=False),
        sa.Column("anomaly_score", sa.Float()),
        sa.Column("threshold", sa.Float()),
        sa.Column("model_id", sa.String(160)),
        sa.Column("model_version", sa.String(160)),
        sa.Column("artifact_sha256", sa.String(64)),
        sa.Column("feature_values", sa.JSON(), nullable=False),
        sa.Column("evidence_codes", sa.JSON(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("processing_ms", sa.Float()),
        sa.CheckConstraint("processing_ms IS NULL OR processing_ms >= 0", name="analysis_processing_nonnegative"),
    )
    op.create_index("ix_analysis_observation", "analysis_result", ["observation_id"])
    op.create_index("ix_analysis_time", "analysis_result", ["analyzed_at_utc"])
    op.create_index("ix_analysis_model", "analysis_result", ["model_version"])
    op.create_table(
        "device_setting",
        sa.Column("key", sa.String(100), primary_key=True),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("updated_at_utc", sa.String(40), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("device_setting")
    op.drop_index("ix_analysis_model", table_name="analysis_result")
    op.drop_index("ix_analysis_time", table_name="analysis_result")
    op.drop_index("ix_analysis_observation", table_name="analysis_result")
    op.drop_table("analysis_result")
    op.drop_index("ix_reference_context", table_name="trusted_network_reference")
    op.drop_table("trusted_network_reference")
    op.drop_index("ix_wifi_observation_bssid", table_name="wifi_observation")
    op.drop_index("ix_wifi_observation_time", table_name="wifi_observation")
    op.drop_index("ix_wifi_observation_scan", table_name="wifi_observation")
    op.drop_table("wifi_observation")
    op.drop_index("ix_scan_status", table_name="local_scan")
    op.drop_index("ix_scan_requested", table_name="local_scan")
    op.drop_table("local_scan")
