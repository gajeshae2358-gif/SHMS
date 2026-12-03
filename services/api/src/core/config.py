import os
import secrets
from pathlib import Path
from typing import List, Optional
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_ENV_FILE = str(Path(__file__).resolve().parents[2] / ".env")

_INSECURE_SECRET_VALUES = {
    "",
    "super-secret-key-for-health-system-monitoring-32chars",
    "health-secret-key-super-secure-change-in-production-min-32-chars!",
    "prod-secret-key-health-system-secure-32chars!",
    "change-me",
    "secret",
}


def normalize_database_url(raw_url: str) -> str:
    """Normalize PostgreSQL / SQLite connection URLs for SQLAlchemy async drivers."""
    url = (raw_url or "").strip()
    if not url:
        return "sqlite+aiosqlite:///./health_system.db"
    if url.startswith("postgres://"):
        return "postgresql+asyncpg://" + url[len("postgres://"):]
    if url.startswith("postgresql+psycopg2://"):
        return "postgresql+asyncpg://" + url[len("postgresql+psycopg2://"):]
    if url.startswith("postgresql+psycopg://"):
        return "postgresql+asyncpg://" + url[len("postgresql+psycopg://"):]
    if url.startswith("postgresql://"):
        return "postgresql+asyncpg://" + url[len("postgresql://"):]
    if url.startswith("sqlite:///") and not url.startswith("sqlite+aiosqlite:///"):
        return "sqlite+aiosqlite://" + url[len("sqlite://"):]
    return url


class Settings(BaseSettings):
    APP_NAME: str = "Smart Health Monitoring System"
    ENVIRONMENT: str = "development"
    DEBUG: bool = False
    ENABLE_DOCS: bool = True
    API_V1_PREFIX: str = "/api/v1"

    SECRET_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    ALGORITHM: str = "HS256"

    # CORS (comma-separated allowed origins; wildcard '*' disallowed with credentials)
    ALLOWED_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Database
    DATABASE_URL: str = "sqlite+aiosqlite:///./health_system.db"
    DB_POOL_SIZE: int = 5
    DB_MAX_OVERFLOW: int = 10
    DB_POOL_TIMEOUT: int = 30
    DB_POOL_RECYCLE: int = 1800
    DB_SSL_MODE: Optional[str] = None

    # Providers ("local" uses built-in bilingual FAQ RAG + factual DB telemetry engine)
    LLM_PROVIDER: str = "local"
    GEMINI_API_KEY: Optional[str] = None
    GEMINI_MODEL: str = "gemini-3.8-flash"
    LLM_TIMEOUT_SECONDS: float = 15.0
    VISION_PROVIDER: str = "mock"
    SPEECH_PROVIDER: str = "mock"
    EMAIL_PROVIDER: str = "mock"
    SMTP_HOST: Optional[str] = None
    SMTP_PORT: int = 587
    SMTP_USERNAME: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    SMTP_FROM_EMAIL: Optional[str] = None
    SMTP_USE_TLS: bool = True
    SMS_PROVIDER: str = "mock"
    TWILIO_ACCOUNT_SID: Optional[str] = None
    TWILIO_AUTH_TOKEN: Optional[str] = None
    TWILIO_FROM_NUMBER: Optional[str] = None
    PUSH_PROVIDER: str = "mock"

    # Storage
    S3_ENDPOINT_URL: Optional[str] = None
    S3_BUCKET_NAME: str = "smart-health-uploads"

    model_config = SettingsConfigDict(env_file=_ENV_FILE, extra="allow")

    @model_validator(mode="after")
    def _validate_security_settings(self) -> "Settings":
        env = (self.ENVIRONMENT or "development").strip().lower()
        self.ENVIRONMENT = env
        is_prod = env == "production"

        if is_prod and self.DEBUG:
            raise ValueError("DEBUG must be false when ENVIRONMENT=production.")

        key = (self.SECRET_KEY or "").strip()
        if not key:
            if is_prod:
                raise ValueError(
                    "SECRET_KEY environment variable must be explicitly configured in production."
                )
            # Ephemeral cryptographically random key for non-production test/dev runs without .env
            key = secrets.token_urlsafe(48)

        if key in _INSECURE_SECRET_VALUES or len(key) < 32:
            raise ValueError(
                "SECRET_KEY is weak or uses an insecure placeholder. Provide >= 32 random characters."
            )

        self.SECRET_KEY = key
        self.DATABASE_URL = normalize_database_url(self.DATABASE_URL)
        return self

    @property
    def cors_origins(self) -> List[str]:
        origins = [o.strip().rstrip("/") for o in (self.ALLOWED_ORIGINS or "").split(",") if o.strip()]
        # Never pass wildcard '*' alongside allow_credentials=True
        return [o for o in origins if o != "*"]


settings = Settings()
