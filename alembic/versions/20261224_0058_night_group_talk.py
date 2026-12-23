"""Night Case: the live talk reaches the company's Telegram group.

Revision ID: 20261224_0058
Revises: 20261223_0057
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision = '20261224_0058'
down_revision = '20261223_0057'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'night_talk_tables',
        sa.Column('game_id', sa.String(64), sa.ForeignKey('games.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('voices', JSONB(), nullable=False),
        sa.Column('quiet', JSONB(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        'night_group_messages',
        sa.Column('chat_id', sa.BigInteger(), primary_key=True, autoincrement=False),
        sa.Column('message_id', sa.BigInteger(), primary_key=True, autoincrement=False),
        sa.Column('game_id', sa.String(64), sa.ForeignKey('games.id', ondelete='CASCADE'), nullable=False),
        sa.Column('status', sa.String(8), nullable=False),
        sa.Column('voice', sa.String(96), nullable=False),
        sa.Column('line_id', sa.String(64)),
        sa.Column('user_id', sa.BigInteger()),
        sa.Column('text', sa.Text()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(status = 'ours' AND line_id IS NULL AND user_id IS NULL AND text IS NULL) OR "
            "(status = 'new' AND line_id IS NULL AND user_id IS NOT NULL AND length(text) BETWEEN 1 AND 500 AND text IS NOT NULL) OR "
            "(status = 'done' AND user_id IS NULL AND text IS NULL)", name='ck_night_group_message_status'),
    )
    # The worker looks for a new word more than once a second; an answer finds the question it belongs to.
    op.create_index('ix_night_group_messages_new', 'night_group_messages', ['created_at'],
                    postgresql_where=sa.text("status = 'new'"))
    op.create_index('ix_night_group_messages_line', 'night_group_messages', ['line_id'],
                    postgresql_where=sa.text('line_id IS NOT NULL'))


def downgrade():
    # Delivery notes only: what was said stays in night_talk_lines.
    op.drop_index('ix_night_group_messages_line', table_name='night_group_messages')
    op.drop_index('ix_night_group_messages_new', table_name='night_group_messages')
    op.drop_table('night_group_messages')
    op.drop_table('night_talk_tables')
