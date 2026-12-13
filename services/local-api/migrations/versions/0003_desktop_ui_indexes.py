"""Indexes for desktop history/search views (additive, no data conversion).

Revision ID: 0003_desktop_ui
Revises: 0002_inference_audit
"""
from alembic import op

revision = "0003_desktop_ui"
down_revision = "0002_inference_audit"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_scan_status_requested", "local_scan", ["status", "requested_at_utc"])
    op.create_index("ix_wifi_ssid_captured", "wifi_observation", ["ssid", "captured_at_utc"])
    op.create_index("ix_wifi_security_captured", "wifi_observation", ["security_protocol", "captured_at_utc"])


def downgrade() -> None:
    op.drop_index("ix_wifi_security_captured", table_name="wifi_observation")
    op.drop_index("ix_wifi_ssid_captured", table_name="wifi_observation")
    op.drop_index("ix_scan_status_requested", table_name="local_scan")
