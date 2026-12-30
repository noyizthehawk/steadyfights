"""add pundit_applications

Revision ID: d7a3e91b5c02
Revises: c4d81e2f9a17
Create Date: 2026-12-29 12:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd7a3e91b5c02'
down_revision: Union[str, Sequence[str], None] = 'c4d81e2f9a17'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'pundit_applications',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False, unique=True),
        sa.Column('channel_id', sa.String(), nullable=False),
        sa.Column('channel_title', sa.String(), nullable=True),
        sa.Column('code', sa.String(), nullable=False),
        sa.Column('status', sa.String(), nullable=False, server_default='unverified'),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('verified_at', sa.DateTime(), nullable=True),
        sa.Column('decided_at', sa.DateTime(), nullable=True),
    )
    op.create_index('ix_pundit_applications_channel_id', 'pundit_applications', ['channel_id'])


def downgrade() -> None:
    op.drop_index('ix_pundit_applications_channel_id', table_name='pundit_applications')
    op.drop_table('pundit_applications')
