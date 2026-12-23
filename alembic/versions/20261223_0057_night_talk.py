"""Night Case live talk: what the players, the host and the heroes of the game say in the common room.

Revision ID: 20261223_0057
Revises: 20261212_0056
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision = '20261223_0057'
down_revision = '20261212_0056'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'night_talk_lines',
        sa.Column('game_id', sa.String(64), sa.ForeignKey('games.id', ondelete='RESTRICT'), primary_key=True),
        sa.Column('id', sa.String(64), primary_key=True),
        sa.Column('seq', sa.BigInteger(), nullable=False),
        sa.Column('voice', sa.String(8), nullable=False),
        sa.Column('character_id', sa.String(96)),
        sa.Column('addressee', sa.String(96), nullable=False),
        sa.Column('reply_to', sa.String(64)),
        sa.Column('window_idx', sa.Integer(), nullable=False),
        sa.Column('sender_account_id', sa.Uuid(), sa.ForeignKey('accounts.id', ondelete='RESTRICT')),
        sa.Column('command_id', sa.String(128)),
        sa.Column('text', sa.Text()),
        sa.Column('fingerprint', sa.String(64)),
        sa.Column('shown_observation', sa.String(96)),
        sa.Column('job_id', sa.String(96), sa.ForeignKey('night_render_jobs.job_id', ondelete='RESTRICT')),
        sa.Column('request', JSONB()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('game_id', 'seq', name='uq_night_talk_seq'),
        sa.UniqueConstraint('game_id', 'sender_account_id', 'command_id', name='uq_night_talk_command'),
        sa.UniqueConstraint('job_id', name='uq_night_talk_job'),
        sa.CheckConstraint('seq >= 1', name='ck_night_talk_seq'),
        sa.CheckConstraint(
            "(voice = 'player' AND sender_account_id IS NOT NULL AND command_id IS NOT NULL AND fingerprint IS NOT NULL "
            "AND text IS NOT NULL AND character_id IS NOT NULL AND job_id IS NULL AND reply_to IS NULL AND request IS NULL) OR "
            "(voice IN ('hero','host') AND sender_account_id IS NULL AND command_id IS NULL AND fingerprint IS NULL "
            "AND text IS NULL AND shown_observation IS NULL AND job_id IS NOT NULL "
            "AND (voice = 'hero') = (character_id IS NOT NULL))", name='ck_night_talk_voice'),
        sa.CheckConstraint('text IS NULL OR (length(text) BETWEEN 1 AND 500 AND octet_length(text) <= 2048)', name='ck_night_talk_text'),
        sa.CheckConstraint('request IS NULL OR octet_length(request::text) <= 65536', name='ck_night_talk_request'),
    )
    op.create_index('ix_night_talk_lines_game_time', 'night_talk_lines', ['game_id', 'created_at'])
    # The worker looks for a waiting reply twice a second.
    op.create_index('ix_night_render_jobs_open', 'night_render_jobs', ['kind', 'expires_at'],
                    postgresql_where=sa.text("status IN ('pending','retry')"))
    install_guard()


def install_guard():
    # Like the rest of the case's history: what was said stays as it was said. The request of a reply is written once.
    op.execute("""CREATE FUNCTION night_talk_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'night_history_immutable'; END IF;
      IF OLD.request IS NOT NULL AND NEW.request IS DISTINCT FROM OLD.request
        OR (to_jsonb(OLD) - 'request') IS DISTINCT FROM (to_jsonb(NEW) - 'request') THEN
        RAISE EXCEPTION 'night_history_immutable';
      END IF;
      RETURN NEW;
    END $$""")
    op.execute('CREATE TRIGGER night_talk_immutable BEFORE UPDATE OR DELETE ON night_talk_lines '
               'FOR EACH ROW EXECUTE FUNCTION night_talk_guard()')


def downgrade():
    bind = op.get_bind()
    if bind.scalar(sa.text('SELECT EXISTS (SELECT 1 FROM night_talk_lines)')):
        raise RuntimeError('night_talk_lines holds what the players said; refusing to delete it by downgrading')
    op.drop_index('ix_night_render_jobs_open', table_name='night_render_jobs')
    op.drop_index('ix_night_talk_lines_game_time', table_name='night_talk_lines')
    op.drop_table('night_talk_lines')
    op.execute('DROP FUNCTION night_talk_guard()')
