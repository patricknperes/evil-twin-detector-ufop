"""Phase 11: scan timing, per-analysis timing and in-app alert events.

Revision ID: 0005_observability
Revises: 0004_historical_imports
"""
from alembic import op
import sqlalchemy as sa

revision = '0005_observability'
down_revision = '0004_historical_imports'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('historical_import_result', sa.Column('feature_duration_ms', sa.Float))
    op.add_column('historical_import_result', sa.Column('inference_duration_ms', sa.Float))
    op.create_table('scan_performance',
        sa.Column('scan_id', sa.String(36), sa.ForeignKey('local_scan.scan_id', ondelete='CASCADE'), primary_key=True),
        sa.Column('normalized_at_utc', sa.String(40), nullable=False),
        sa.Column('scan_duration_ms', sa.Float),
        sa.Column('normalize_duration_ms', sa.Float),
        sa.Column('persistence_duration_ms', sa.Float),
        sa.Column('analysis_duration_ms', sa.Float),
        sa.Column('end_to_end_ms', sa.Float),
        sa.Column('process_cpu_delta_ms', sa.Float),
        sa.Column('memory_rss_bytes', sa.BigInteger),
        sa.Column('memory_reason_code', sa.String(80)),
        sa.Column('observation_count', sa.Integer, nullable=False, server_default='0'),
        sa.Column('eligible_count', sa.Integer),
        sa.Column('metric_version', sa.String(16), nullable=False, server_default='phase11'),
        sa.CheckConstraint('observation_count >= 0 AND (eligible_count IS NULL OR eligible_count >= 0)', name='ck_scan_perf_counts'),
        sa.CheckConstraint('end_to_end_ms IS NULL OR end_to_end_ms >= 0', name='ck_scan_perf_time'),
    )
    op.create_table('analysis_performance',
        sa.Column('analysis_id', sa.String(36), sa.ForeignKey('analysis_result.analysis_id', ondelete='CASCADE'), primary_key=True),
        sa.Column('feature_duration_ms', sa.Float),
        sa.Column('inference_duration_ms', sa.Float),
        sa.Column('metric_version', sa.String(16), nullable=False, server_default='phase11'),
        sa.CheckConstraint('feature_duration_ms IS NULL OR feature_duration_ms >= 0', name='ck_analysis_features_time'),
        sa.CheckConstraint('inference_duration_ms IS NULL OR inference_duration_ms >= 0', name='ck_analysis_inference_time'),
    )
    op.create_table('alert_event',
        sa.Column('alert_id', sa.String(36), primary_key=True),
        sa.Column('analysis_id', sa.String(36), sa.ForeignKey('analysis_result.analysis_id', ondelete='CASCADE'), nullable=False, unique=True),
        sa.Column('observation_id', sa.String(36), sa.ForeignKey('wifi_observation.observation_id', ondelete='CASCADE'), nullable=False),
        sa.Column('dedup_key', sa.String(64), nullable=False),
        sa.Column('created_at_utc', sa.String(40), nullable=False),
        sa.Column('state', sa.String(20), nullable=False),
        sa.Column('acknowledged_at_utc', sa.String(40)),
        sa.Column('model_version', sa.String(160), nullable=False),
        sa.Column('reference_id', sa.String(36), nullable=False),
        sa.Column('evidence_codes', sa.JSON, nullable=False),
        sa.CheckConstraint("state IN ('NEW','ACKNOWLEDGED','DISMISSED')", name='ck_alert_state'),
    )
    op.create_index('ix_alert_created', 'alert_event', ['created_at_utc', 'alert_id'])
    op.create_index('ix_alert_dedup', 'alert_event', ['dedup_key', 'created_at_utc'])
    op.create_index('ix_alert_state', 'alert_event', ['state', 'created_at_utc'])


def downgrade():
    op.drop_index('ix_alert_state', table_name='alert_event')
    op.drop_index('ix_alert_dedup', table_name='alert_event')
    op.drop_index('ix_alert_created', table_name='alert_event')
    op.drop_table('alert_event')
    op.drop_table('analysis_performance')
    op.drop_table('scan_performance')
    op.drop_column('historical_import_result', 'inference_duration_ms')
    op.drop_column('historical_import_result', 'feature_duration_ms')
