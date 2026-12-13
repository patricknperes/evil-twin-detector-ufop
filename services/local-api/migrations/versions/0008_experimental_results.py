"""Store exploratory results separately from official detection records."""
from alembic import op
import sqlalchemy as sa

revision = '0008_experimental_results'
down_revision = '0007_session_purpose'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('experimental_result',
        sa.Column('observation_id', sa.String(36), sa.ForeignKey('wifi_observation.observation_id', ondelete='CASCADE'), primary_key=True),
        sa.Column('model_version', sa.String(32), primary_key=True),
        sa.Column('analyzed_at_utc', sa.String(40), nullable=False),
        sa.Column('payload', sa.JSON(), nullable=False))
    op.create_index('ix_experimental_result_time', 'experimental_result', ['analyzed_at_utc'])


def downgrade():
    op.drop_index('ix_experimental_result_time', table_name='experimental_result')
    op.drop_table('experimental_result')
