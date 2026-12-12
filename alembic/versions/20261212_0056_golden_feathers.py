"""«Золотые перья»: the account's feather journal (qw_farm/feathers.py, docs/tasks/FARM_GOLDEN_FEATHERS.md).

Revision ID: 20261212_0056
Revises: 20261127_0055
"""
from alembic import op
import sqlalchemy as sa

revision = "20261212_0056"
down_revision = "20261127_0055"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('feather_events',
        sa.Column('account_id', sa.Uuid(), sa.ForeignKey('accounts.id', ondelete='RESTRICT'), primary_key=True),
        sa.Column('key', sa.String(64), primary_key=True),
        sa.Column('source', sa.String(16), nullable=False),
        sa.Column('amount', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.Float(), nullable=False),
        sa.CheckConstraint('amount <> 0 AND amount BETWEEN -100000 AND 100000', name='ck_feather_events_amount'))


def downgrade():
    bind = op.get_bind()
    if bind.scalar(sa.text('SELECT EXISTS (SELECT 1 FROM feather_events)')):
        raise RuntimeError('feather_events holds the players\' feathers; refusing to delete it by downgrading')
    op.drop_table('feather_events')
