"""Classify new collection sessions without reclassifying history."""
from alembic import op
import sqlalchemy as sa

revision = '0007_session_purpose'
down_revision = '0006_scientific_collection'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('scientific_session', sa.Column(
        'purpose', sa.String(24),
        sa.CheckConstraint("purpose IN ('PILOT','NORMAL_CAMPAIGN','CONTROLLED_LAB','LEGACY_UNCLASSIFIED')", name='ck_science_purpose'),
        nullable=False, server_default='LEGACY_UNCLASSIFIED'))


def downgrade():
    # Removing this column loses provenance; restore the pre-migration backup instead.
    raise RuntimeError('Session purpose migration is intentionally irreversible')
