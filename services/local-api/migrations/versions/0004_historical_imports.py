"""Administrative import jobs, per-line outcomes and immutable scientific version pins.

Revision ID: 0004_historical_imports
Revises: 0003_desktop_ui
"""
from alembic import op
import sqlalchemy as sa

revision = '0004_historical_imports'
down_revision = '0003_desktop_ui'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('historical_import_job',
        sa.Column('import_id', sa.String(36), primary_key=True),
        sa.Column('actor_user_id', sa.String(36), nullable=False),
        sa.Column('created_at_utc', sa.String(40), nullable=False),
        sa.Column('started_at_utc', sa.String(40)),
        sa.Column('finished_at_utc', sa.String(40)),
        sa.Column('original_filename', sa.String(200), nullable=False),
        sa.Column('format', sa.String(4), nullable=False),
        sa.Column('file_sha256', sa.String(64), nullable=False),
        sa.Column('file_bytes', sa.Integer, nullable=False),
        sa.Column('storage_name', sa.String(64), nullable=False),
        sa.Column('column_names', sa.JSON, nullable=False),
        sa.Column('source_rows', sa.Integer, nullable=False),
        sa.Column('field_mapping', sa.JSON, nullable=False),
        sa.Column('status', sa.String(32), nullable=False),
        sa.Column('reference_id', sa.String(36)),
        sa.Column('model_version', sa.String(160)),
        sa.Column('artifact_sha256', sa.String(64)),
        sa.Column('feature_schema_version', sa.String(160)),
        sa.Column('processed_count', sa.Integer, nullable=False, server_default='0'),
        sa.Column('invalid_count', sa.Integer, nullable=False, server_default='0'),
        sa.Column('normal_count', sa.Integer, nullable=False, server_default='0'),
        sa.Column('suspicious_count', sa.Integer, nullable=False, server_default='0'),
        sa.Column('inconclusive_count', sa.Integer, nullable=False, server_default='0'),
        sa.Column('error_count', sa.Integer, nullable=False, server_default='0'),
        sa.Column('cancel_requested', sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column('error_code', sa.String(80)),
        sa.CheckConstraint('file_bytes >= 0 AND source_rows >= 0 AND processed_count >= 0 AND invalid_count >= 0', name='ck_import_nonnegative'),
    )
    op.create_index('ix_import_actor_created', 'historical_import_job', ['actor_user_id','created_at_utc'])
    op.create_index('ix_import_status', 'historical_import_job', ['status','created_at_utc'])
    op.create_table('historical_import_result',
        sa.Column('import_id', sa.String(36), sa.ForeignKey('historical_import_job.import_id', ondelete='CASCADE'), primary_key=True),
        sa.Column('source_line', sa.Integer, primary_key=True),
        sa.Column('captured_at_utc', sa.String(40)),
        sa.Column('ssid', sa.Text),
        sa.Column('bssid', sa.String(32)),
        sa.Column('status', sa.String(32), nullable=False),
        sa.Column('reason_code', sa.String(80)),
        sa.Column('eligibility', sa.String(40)),
        sa.Column('score', sa.Float),
        sa.Column('threshold', sa.Float),
        sa.Column('reference_id', sa.String(36)),
        sa.Column('model_version', sa.String(160)),
        sa.Column('artifact_sha256', sa.String(64)),
        sa.Column('evidence_codes', sa.JSON, nullable=False),
        sa.Column('processing_ms', sa.Float),
        sa.CheckConstraint('score IS NULL OR (threshold IS NOT NULL AND model_version IS NOT NULL)', name='ck_import_score_traceable'),
    )
    op.create_index('ix_import_result_status', 'historical_import_result', ['import_id','status','source_line'])


def downgrade():
    op.drop_index('ix_import_result_status', table_name='historical_import_result')
    op.drop_table('historical_import_result')
    op.drop_index('ix_import_status', table_name='historical_import_job')
    op.drop_index('ix_import_actor_created', table_name='historical_import_job')
    op.drop_table('historical_import_job')
