from alembic import context
from sqlalchemy import create_engine, pool

from app.core.config import get_settings
from app.models import report  # noqa: F401
from app.models.family import Base


def run_migrations_offline() -> None:
    context.configure(dialect_name="postgresql", target_metadata=Base.metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    settings = get_settings()
    engine = create_engine(
        settings.postgres_url(), poolclass=pool.NullPool,
        connect_args={"connect_timeout": settings.probe_timeout_seconds, "options": "-c timezone=UTC"},
    )
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=Base.metadata)
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
