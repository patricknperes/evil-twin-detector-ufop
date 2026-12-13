"""Append-only reference approval trail and inference access indexes.

Revision ID: 0002_inference_audit
Revises: 0001_initial
"""

from alembic import op
import sqlalchemy as sa

revision = "0002_inference_audit"
down_revision = "0001_initial"
branch_labels = None
depends_on = None

def upgrade() -> None:
    op.create_table(
        "reference_approval_event",
        sa.Column("event_id", sa.String(36), primary_key=True),
        sa.Column("reference_id", sa.String(36), sa.ForeignKey("trusted_network_reference.reference_id", ondelete="RESTRICT"), nullable=False),
        sa.Column("action", sa.String(20), nullable=False),
        sa.Column("occurred_at_utc", sa.String(40), nullable=False),
        sa.Column("actor", sa.Text(), nullable=False),
        sa.Column("reason_code", sa.String(64), nullable=False),
        sa.CheckConstraint("action IN ('APPROVED', 'REVOKED')", name="valid_reference_action"),
    )
    op.create_index("ix_reference_event_lookup", "reference_approval_event", ["reference_id", "occurred_at_utc"])
    op.create_index("ix_reference_context_ssid", "trusted_network_reference", ["context_id", "ssid", "approved_at_utc"])
    op.create_index("ix_analysis_status", "analysis_result", ["status", "analyzed_at_utc"])
    op.create_index("uq_live_observation_analysis", "analysis_result", ["observation_id", "origin"],
                    unique=True, sqlite_where=sa.text("origin = 'LIVE_SCAN'"))

def downgrade() -> None:
    op.drop_index("uq_live_observation_analysis", table_name="analysis_result")
    op.drop_index("ix_analysis_status", table_name="analysis_result")
    op.drop_index("ix_reference_context_ssid", table_name="trusted_network_reference")
    op.drop_index("ix_reference_event_lookup", table_name="reference_approval_event")
    op.drop_table("reference_approval_event")
