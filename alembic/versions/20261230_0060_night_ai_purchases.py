"""Night Case: AI hosts on sale and the purchases of the parties.

Revision ID: 20261230_0060
Revises: 20261224_0059
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision = '20261230_0060'
down_revision = '20261224_0059'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'night_ai_offers',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('profile_id', sa.Uuid(), sa.ForeignKey('night_ai_profiles.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('title', sa.String(60), nullable=False),
        sa.Column('about', sa.String(200), nullable=False),
        sa.Column('sample', JSONB()),
        sa.Column('stars', sa.Integer(), nullable=False),
        sa.Column('max_requests', sa.Integer(), nullable=False),
        sa.Column('enabled', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('created_by_subject', sa.String(96), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('stars BETWEEN 1 AND 10000 AND max_requests BETWEEN 50 AND 1200', name='ck_nai_offer_price'),
        sa.CheckConstraint('length(title) BETWEEN 1 AND 60', name='ck_nai_offer_title'),
        sa.CheckConstraint("sample IS NULL OR (jsonb_typeof(sample)='object' AND octet_length(sample::text)<=4096)", name='ck_nai_offer_sample'),
    )
    op.create_table(
        'night_ai_purchases',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('game_id', sa.String(64), sa.ForeignKey('games.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('account_id', sa.Uuid(), sa.ForeignKey('accounts.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('offer_id', sa.Uuid(), sa.ForeignKey('night_ai_offers.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('profile_id', sa.Uuid(), sa.ForeignKey('night_ai_profiles.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('title', sa.String(60), nullable=False),
        sa.Column('stars', sa.Integer(), nullable=False),
        sa.Column('max_requests', sa.Integer(), nullable=False),
        sa.Column('method', sa.String(8), nullable=False, server_default='stars'),
        sa.Column('status', sa.String(12), nullable=False),
        sa.Column('payer_id', sa.BigInteger()),
        sa.Column('charge_id', sa.String(256)),
        sa.Column('binding_id', sa.Uuid()),
        sa.Column('reason', sa.String(32)),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('paid_at', sa.DateTime(timezone=True)),
        sa.Column('closed_at', sa.DateTime(timezone=True)),
        sa.CheckConstraint("method='stars' AND status IN ('invoice','cancelled','paid','active','done','refund_due','refunded')", name='ck_nai_purchase_status'),
        sa.CheckConstraint("(status IN ('invoice','cancelled')) = (charge_id IS NULL) AND (charge_id IS NULL) = (payer_id IS NULL) AND (charge_id IS NULL) = (paid_at IS NULL)", name='ck_nai_purchase_paid'),
        sa.CheckConstraint("(status IN ('refund_due','refunded')) = (reason IS NOT NULL) AND (status IN ('cancelled','done','refunded')) = (closed_at IS NOT NULL)", name='ck_nai_purchase_closed'),
    )
    op.create_index('uq_nai_purchase_charge', 'night_ai_purchases', ['charge_id'], unique=True,
                    postgresql_where=sa.text('charge_id IS NOT NULL'))
    # One AI host is paid for per party: the second payment of a race goes back.
    op.create_index('uq_nai_purchase_live', 'night_ai_purchases', ['game_id'], unique=True,
                    postgresql_where=sa.text("status IN ('paid','active')"))
    op.create_index('ix_nai_purchase_status', 'night_ai_purchases', ['status', 'created_at'])


def downgrade():
    op.drop_table('night_ai_purchases')
    op.drop_table('night_ai_offers')
