"""Local scientific collection metadata; does not approve any dataset.

Revision ID: 0006_scientific_collection
Revises: 0005_observability
"""
from alembic import op
import sqlalchemy as sa

revision = '0006_scientific_collection'
down_revision = '0005_observability'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('scientific_environment',
        sa.Column('environment_id', sa.String(36), primary_key=True),
        sa.Column('code', sa.String(64), nullable=False, unique=True),
        sa.Column('description', sa.Text, nullable=False),
        sa.Column('created_at_utc', sa.String(40), nullable=False))
    op.create_table('scientific_access_point',
        sa.Column('ap_id', sa.String(36), primary_key=True),
        sa.Column('environment_id', sa.String(36), sa.ForeignKey('scientific_environment.environment_id', ondelete='RESTRICT'), nullable=False),
        sa.Column('label', sa.String(100), nullable=False),
        sa.Column('ssid', sa.Text, nullable=False),
        sa.Column('bssid', sa.String(17), nullable=False),
        sa.Column('authorization_note', sa.Text, nullable=False),
        sa.Column('created_at_utc', sa.String(40), nullable=False))
    op.create_index('uq_science_ap_identity', 'scientific_access_point', ['environment_id', 'ssid', 'bssid'], unique=True)
    op.create_table('scientific_session',
        sa.Column('session_id', sa.String(36), primary_key=True),
        sa.Column('ap_id', sa.String(36), sa.ForeignKey('scientific_access_point.ap_id', ondelete='RESTRICT'), nullable=False),
        sa.Column('label', sa.String(100), nullable=False),
        sa.Column('condition', sa.Text, nullable=False),
        sa.Column('platform', sa.String(12), nullable=False),
        sa.Column('interface_id', sa.String(128), nullable=False),
        sa.Column('target_scans', sa.Integer, nullable=False),
        sa.Column('planned_interval_seconds', sa.Integer, nullable=False),
        sa.Column('started_at_utc', sa.String(40), nullable=False),
        sa.Column('ended_at_utc', sa.String(40)),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('snapshot', sa.JSON),
        sa.CheckConstraint("status IN ('ACTIVE','FINISHED','CANCELLED')", name='ck_science_status'),
        sa.CheckConstraint('target_scans BETWEEN 1 AND 1000', name='ck_science_target'),
        sa.CheckConstraint('planned_interval_seconds BETWEEN 120 AND 86400', name='ck_science_interval'))
    op.create_index('uq_science_active', 'scientific_session', ['status'], unique=True, sqlite_where=sa.text("status = 'ACTIVE'"))
    op.create_index('ix_science_session_ap', 'scientific_session', ['ap_id', 'started_at_utc'])


def downgrade():
    op.drop_table('scientific_session')
    op.drop_table('scientific_access_point')
    op.drop_table('scientific_environment')
