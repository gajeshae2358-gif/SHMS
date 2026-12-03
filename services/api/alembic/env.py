import asyncio
import os
import sys
from logging.config import fileConfig

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from src.core.config import settings
from src.core.database import Base, prepare_database_engine_args
import src.core.models  # noqa: F401 - register all ORM models on Base.metadata

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _get_effective_database_url() -> str:
    raw = os.environ.get("DATABASE_URL") or config.get_main_option("sqlalchemy.url") or settings.DATABASE_URL
    return raw


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode without opening a live DB socket."""
    raw_url = os.environ.get("DATABASE_URL") or settings.DATABASE_URL
    cleaned_url, _ = prepare_database_engine_args(raw_url, db_ssl_mode=settings.DB_SSL_MODE)
    context.configure(
        url=cleaned_url,
        target_metadata=target_metadata,
        literal_binds=True,
        compare_type=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Run migrations in 'online' mode using asyncpg / aiosqlite."""
    raw_url = os.environ.get("DATABASE_URL") or settings.DATABASE_URL
    cleaned_url, engine_kwargs = prepare_database_engine_args(
        raw_url,
        db_ssl_mode=os.environ.get("DB_SSL_MODE") or settings.DB_SSL_MODE,
    )
    # NullPool avoids holding idle pooled sockets during short-lived CLI migrations
    for pool_arg in ("pool_size", "max_overflow", "pool_timeout", "pool_recycle", "pool_use_lifo"):
        engine_kwargs.pop(pool_arg, None)
    engine_kwargs["poolclass"] = NullPool

    connectable = create_async_engine(cleaned_url, **engine_kwargs)
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
