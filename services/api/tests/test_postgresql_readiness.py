import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text

from src.core.config import normalize_database_url
from src.core.database import (
    AsyncSessionLocal,
    engine,
    prepare_database_engine_args,
)
from src.core.models import (
    Device,
    FamilyInvitation,
    HealthReading,
    OtpChallenge,
    User,
    UserProfile,
    UserRole,
)
from src.core.security import hash_password, hash_token


def test_database_url_normalization():
    assert normalize_database_url("postgres://u:p@host:5432/db") == "postgresql+asyncpg://u:p@host:5432/db"
    assert normalize_database_url("postgresql://u:p@host:5432/db") == "postgresql+asyncpg://u:p@host:5432/db"
    assert (
        normalize_database_url("postgresql+psycopg2://u:p@host:5432/db")
        == "postgresql+asyncpg://u:p@host:5432/db"
    )
    assert normalize_database_url("sqlite:///./local.db") == "sqlite+aiosqlite:///./local.db"


def test_prepare_engine_args_strips_sslmode_and_sets_pool_pre_ping():
    cleaned_url, kwargs = prepare_database_engine_args(
        "postgres://render_u:secret_p@dpg-123.oregon-postgres.render.com/shms?sslmode=require&channel_binding=require"
    )
    assert cleaned_url == "postgresql+asyncpg://render_u:secret_p@dpg-123.oregon-postgres.render.com/shms"
    assert kwargs["pool_pre_ping"] is True
    assert kwargs["pool_size"] >= 1
    assert kwargs["max_overflow"] >= 1
    assert kwargs["connect_args"]["ssl"] == "require"
    assert kwargs["connect_args"]["server_settings"]["application_name"] == "shms_api"


@pytest.mark.asyncio
async def test_readyz_reports_connected_database(client: AsyncClient):
    res = await client.get("/readyz")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ready"
    assert body["database"] == "connected"
    assert body["dialect"] in {"sqlite", "postgresql"}


@pytest.mark.asyncio
async def test_database_crud_and_cascade_persistence():
    uid = f"usr-pgcrud-{uuid.uuid4().hex[:8]}"
    email = f"pgcrud_{uuid.uuid4().hex[:8]}@test.invalid"
    device_id = f"dev-pgcrud-{uuid.uuid4().hex[:8]}"
    reading_id = f"hr-pgcrud-{uuid.uuid4().hex[:8]}"
    otp_id = f"otp-pgcrud-{uuid.uuid4().hex[:8]}"
    inv_id = f"inv-pgcrud-{uuid.uuid4().hex[:8]}"
    now = datetime.now(timezone.utc)

    # Create
    async with AsyncSessionLocal() as db:
        db.add(
            User(
                id=uid,
                email=email,
                password_hash=hash_password("PgCrudTest!2026"),
                status="active",
            )
        )
        await db.flush()
        db.add(UserProfile(user_id=uid, full_name="PG CRUD Initial"))
        db.add(UserRole(user_id=uid, role="primary_user"))
        db.add(
            Device(
                id=device_id,
                user_id=uid,
                display_name="PG Test Watch",
                route="ble",
                status="connected",
            )
        )
        await db.flush()
        db.add(
            HealthReading(
                id=reading_id,
                user_id=uid,
                device_id=device_id,
                metric_code="heart_rate",
                measured_at=now,
                value_num=72.0,
                unit="bpm",
                source_type="device",
                quality="good",
            )
        )
        db.add(
            OtpChallenge(
                id=otp_id,
                purpose="login",
                contact=email,
                code_hash=hash_token(otp_id),
                expires_at=now + timedelta(minutes=10),
            )
        )
        db.add(
            FamilyInvitation(
                id=inv_id,
                token_hash=hash_token(inv_id),
                owner_id=uid,
                contact="caregiver@test.invalid",
                role="caregiver",
                permissions=["vitals"],
                expires_at=now + timedelta(days=7),
            )
        )
        await db.commit()

    # Read & Update
    async with AsyncSessionLocal() as db:
        prof = (await db.execute(select(UserProfile).where(UserProfile.user_id == uid))).scalar_one()
        assert prof.full_name == "PG CRUD Initial"
        prof.full_name = "PG CRUD Updated"

        reading = (await db.execute(select(HealthReading).where(HealthReading.id == reading_id))).scalar_one()
        assert reading.value_num == 72.0
        reading.value_num = 75.0
        reading.quality = "verified"
        await db.commit()

    # Verify Update persisted across sessions, then Delete user and verify cascades
    async with AsyncSessionLocal() as db:
        prof2 = (await db.execute(select(UserProfile).where(UserProfile.user_id == uid))).scalar_one()
        assert prof2.full_name == "PG CRUD Updated"
        reading2 = (await db.execute(select(HealthReading).where(HealthReading.id == reading_id))).scalar_one()
        assert reading2.value_num == 75.0
        assert reading2.quality == "verified"

        u = (await db.execute(select(User).where(User.id == uid))).scalar_one()
        await db.delete(u)
        otp = (await db.execute(select(OtpChallenge).where(OtpChallenge.id == otp_id))).scalar_one()
        await db.delete(otp)
        await db.commit()

    # Confirm child rows cascaded away cleanly
    async with AsyncSessionLocal() as db:
        assert (await db.execute(select(User).where(User.id == uid))).scalar_one_or_none() is None
        assert (await db.execute(select(HealthReading).where(HealthReading.id == reading_id))).scalar_one_or_none() is None
        assert (await db.execute(select(Device).where(Device.id == device_id))).scalar_one_or_none() is None
        assert (
            await db.execute(select(FamilyInvitation).where(FamilyInvitation.id == inv_id))
        ).scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_foreign_keys_enforced_and_constraints_present():
    async with engine.connect() as conn:
        if engine.dialect.name == "sqlite":
            fk_enabled = (await conn.execute(text("PRAGMA foreign_keys"))).scalar_one()
            assert fk_enabled == 1
            violations = (await conn.execute(text("PRAGMA foreign_key_check"))).fetchall()
            assert violations == []
        else:
            fk_count = (
                await conn.execute(
                    text(
                        "SELECT COUNT(*) FROM information_schema.table_constraints "
                        "WHERE constraint_type = 'FOREIGN KEY' AND table_schema = 'public'"
                    )
                )
            ).scalar_one()
            assert fk_count >= 25
