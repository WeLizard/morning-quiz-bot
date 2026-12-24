"""Night Case: what the players say about a closed case.

Revision ID: 20261224_0059
Revises: 20261224_0058
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision = '20261224_0059'
down_revision = '20261224_0058'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'night_surveys',
        sa.Column('game_id', sa.String(64), sa.ForeignKey('games.id', ondelete='RESTRICT'), primary_key=True),
        sa.Column('account_id', sa.Uuid(), sa.ForeignKey('accounts.id', ondelete='RESTRICT'), primary_key=True),
        sa.Column('hero', sa.String(80), nullable=False),
        sa.Column('side', sa.String(16), nullable=False),
        sa.Column('status', sa.String(8), nullable=False),
        sa.Column('answers', JSONB(), nullable=False),
        sa.Column('user_id', sa.BigInteger()),
        sa.Column('asked', JSONB(), nullable=False),
        sa.Column('asked_at', sa.DateTime(timezone=True)),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('open', 'done', 'refused')", name='ck_night_survey_status'),
        sa.CheckConstraint("side IN ('investigation', 'shadow', 'independent')", name='ck_night_survey_side'),
        sa.CheckConstraint('octet_length(answers::text) <= 262144', name='ck_night_survey_answers'),
        sa.CheckConstraint('(user_id IS NULL) = (asked_at IS NULL)', name='ck_night_survey_asked'),
    )
    # The bot looks here at every private message: whose question it answers.
    op.create_index('ix_night_surveys_user', 'night_surveys', ['user_id', 'asked_at'],
                    postgresql_where=sa.text('user_id IS NOT NULL'))


def downgrade():
    op.drop_index('ix_night_surveys_user', table_name='night_surveys')
    op.drop_table('night_surveys')
