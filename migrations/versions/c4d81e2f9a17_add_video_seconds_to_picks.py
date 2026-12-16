"""add video_seconds to picks

Revision ID: c4d81e2f9a17
Revises: 1886097f2bc9
Create Date: 2026-12-16 18:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c4d81e2f9a17'
down_revision: Union[str, Sequence[str], None] = '1886097f2bc9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('picks', sa.Column('video_seconds', sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column('picks', 'video_seconds')
