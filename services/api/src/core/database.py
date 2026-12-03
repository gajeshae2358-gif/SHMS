from typing import Any, Dict, Optional, Tuple
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import declarative_base

from src.core.config import normalize_database_url, settings


def prepare_database_engine_args(
    raw_url: str,
    db_ssl_mode: Optional[str] = None,
) -> Tuple[str, Dict[str, Any]]:
    """
    Normalize a database URL and return `(cleaned_url, create_async_engine_kwargs)`.
    Handles Render/Heroku `postgres://` URLs, `sslmode` translation for asyncpg,
    `pool_pre_ping`, and SQLite FK enforcement.
    """
    normalized_url = normalize_database_url(raw_url)
    engine_kwargs: Dict[str, Any] = {
        "echo": False,
        "future": True,
        "pool_pre_ping": True,
    }

    if normalized_url.startswith("postgresql+asyncpg://"):
        parts = urlsplit(normalized_url)
        query_items = parse_qsl(parts.query, keep_blank_values=True)
        extracted_ssl: Optional[str] = None
        filtered_query = []
        for k, v in query_items:
            key_lower = k.lower()
            if key_lower == "sslmode":
                extracted_ssl = v.strip().lower()
            elif key_lower == "channel_binding":
                # asyncpg does not accept libpq's channel_binding kwarg in URL params
                continue
            else:
                filtered_query.append((k, v))

        cleaned_url = urlunsplit(
            (parts.scheme, parts.netloc, parts.path, urlencode(filtered_query), parts.fragment)
        )

        connect_args: Dict[str, Any] = {
            "server_settings": {"application_name": "shms_api"},
        }
        effective_ssl = (db_ssl_mode or extracted_ssl or "").strip().lower()
        if effective_ssl == "disable":
            connect_args["ssl"] = False
        elif effective_ssl in {"allow", "prefer", "require", "verify-ca", "verify-full"}:
            connect_args["ssl"] = effective_ssl

        engine_kwargs.update(
            {
                "pool_size": settings.DB_POOL_SIZE,
                "max_overflow": settings.DB_MAX_OVERFLOW,
                "pool_timeout": settings.DB_POOL_TIMEOUT,
                "pool_recycle": settings.DB_POOL_RECYCLE,
                "pool_use_lifo": True,
                "connect_args": connect_args,
            }
        )
        return cleaned_url, engine_kwargs

    if normalized_url.startswith("sqlite"):
        engine_kwargs["connect_args"] = {"check_same_thread": False}
        return normalized_url, engine_kwargs

    return normalized_url, engine_kwargs


def _enable_sqlite_foreign_keys(sync_engine) -> None:
    """Enforce SQLite ON DELETE CASCADE / SET NULL and FK constraints identically to PostgreSQL."""
    @event.listens_for(sync_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def create_configured_async_engine(
    database_url: Optional[str] = None,
    db_ssl_mode: Optional[str] = None,
) -> AsyncEngine:
    cleaned_url, engine_kwargs = prepare_database_engine_args(
        database_url or settings.DATABASE_URL,
        db_ssl_mode=db_ssl_mode if db_ssl_mode is not None else settings.DB_SSL_MODE,
    )
    async_engine = create_async_engine(cleaned_url, **engine_kwargs)
    if cleaned_url.startswith("sqlite"):
        _enable_sqlite_foreign_keys(async_engine.sync_engine)
    return async_engine


engine = create_configured_async_engine()

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)

Base = declarative_base()


async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()


async def check_database_health() -> bool:
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False
