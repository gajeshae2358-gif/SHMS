import json
import smtplib
import uuid
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import select

from src.core.config import settings
from src.core.database import AsyncSessionLocal
from src.core.exceptions import AppException
from src.core.models import (
    DoseEvent,
    FamilyLink,
    HealthReading,
    LinkPermission,
    Medication,
    MedicationSchedule,
    MetricType,
    Report,
    User,
    UserProfile,
    UserRole,
)
from src.core.security import create_access_token, verify_password
from src.modules.auth.service import OtpDispatcher
from src.scripts.bootstrap_admin import bootstrap_admin_from_env, ensure_admin_account


async def _ensure_metric_type(db, code: str = "heart_rate") -> None:
    existing = (await db.execute(select(MetricType).where(MetricType.code == code))).scalar_one_or_none()
    if not existing:
        db.add(
            MetricType(
                code=code,
                display_name={"en": "Heart Rate", "ta": "Heart Rate"},
                canonical_unit="bpm",
                value_schema={"type": "number"},
                plausibility={"min": 30, "max": 240},
            )
        )
        await db.flush()


async def _create_test_user(db, role: str) -> tuple[User, dict]:
    uid = f"usr-test-{uuid.uuid4().hex[:12]}"
    user = User(id=uid, email=f"{uid}@test.local", status="active")
    db.add(user)
    await db.flush()
    db.add(UserProfile(user_id=uid, full_name=f"Test {role}"))
    db.add(UserRole(user_id=uid, role=role))
    await db.flush()
    token = create_access_token(data={"sub": uid, "role": role})
    return user, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_otp_dispatcher_smtp_and_twilio(monkeypatch):
    sent_emails = []
    sent_sms = []

    class FakeSMTP:
        def __init__(self, host, port, timeout=10):
            self.host = host
            self.port = port
            self.tls_started = False
            self.logged_in = None

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def starttls(self):
            self.tls_started = True

        def login(self, username, password):
            self.logged_in = (username, password)

        def send_message(self, msg):
            sent_emails.append(
                {
                    "host": self.host,
                    "port": self.port,
                    "tls": self.tls_started,
                    "auth": self.logged_in,
                    "to": msg["To"],
                    "subject": msg["Subject"],
                    "body": msg.get_content(),
                }
            )

    async def fake_post(self, url, auth=None, data=None, **kwargs):
        sent_sms.append({"url": url, "auth": auth, "data": data})
        return httpx.Response(201, json={"sid": "SM_TEST"})

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    # Misconfigured SMTP fails explicitly
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "smtp")
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    with pytest.raises(AppException) as exc_smtp:
        await OtpDispatcher.send_otp("user@example.com", "482910", "login", "en")
    assert exc_smtp.value.code == "otp_provider_misconfigured"

    # Configured SMTP dispatches real email payload
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.example.test")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USERNAME", "mailer")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "app-pass")
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "noreply@example.test")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)
    await OtpDispatcher.send_otp("user@example.com", "482910", "login", "en")

    assert len(sent_emails) == 1
    assert sent_emails[0]["to"] == "user@example.test".replace("example.test", "example.com")
    assert sent_emails[0]["tls"] is True
    assert "482910" in sent_emails[0]["body"]

    # Misconfigured Twilio fails explicitly
    monkeypatch.setattr(settings, "SMS_PROVIDER", "twilio")
    monkeypatch.setattr(settings, "TWILIO_ACCOUNT_SID", "")
    with pytest.raises(AppException) as exc_sms:
        await OtpDispatcher.send_otp("+919876543210", "931720", "register", "en")
    assert exc_sms.value.code == "otp_provider_misconfigured"

    # Configured Twilio dispatches SMS
    monkeypatch.setattr(settings, "TWILIO_ACCOUNT_SID", "AC_TEST_SID")
    monkeypatch.setattr(settings, "TWILIO_AUTH_TOKEN", "test_auth_token")
    monkeypatch.setattr(settings, "TWILIO_FROM_NUMBER", "+15005550006")
    await OtpDispatcher.send_otp("+919876543210", "931720", "register", "ta")

    assert len(sent_sms) == 1
    assert "/Accounts/AC_TEST_SID/Messages.json" in sent_sms[0]["url"]
    assert sent_sms[0]["data"]["To"] == "+919876543210"
    assert "931720" in sent_sms[0]["data"]["Body"]


@pytest.mark.asyncio
async def test_bootstrap_admin_from_env_idempotent(monkeypatch):
    admin_email = f"admin-{uuid.uuid4().hex[:8]}@example.test"
    monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", admin_email)
    monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", "StrongPass!2026")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_NAME", "Production Ops Admin")

    async with AsyncSessionLocal() as db:
        created = await bootstrap_admin_from_env(db)
        await db.commit()
        assert created is True

        # Second call is a no-op (idempotent)
        created_again = await bootstrap_admin_from_env(db)
        assert created_again is False

        # Verify persisted account + role + password hash
        user = (await db.execute(select(User).where(User.email == admin_email))).scalar_one()
        roles = list((await db.execute(select(UserRole.role).where(UserRole.user_id == user.id))).scalars().all())
        assert "admin" in roles
        assert verify_password("StrongPass!2026", user.password_hash)

        # Cleanup
        await db.delete(user)
        await db.commit()

    # Password policy guard check
    async with AsyncSessionLocal() as db:
        with pytest.raises(ValueError):
            await ensure_admin_account(db, email="bad@example.test", password="short")


@pytest.mark.asyncio
async def test_reports_multi_subject_real_metrics_and_file_download(client: httpx.AsyncClient):
    today = date.today()
    week_ago = today - timedelta(days=7)

    async with AsyncSessionLocal() as db:
        await _ensure_metric_type(db, "heart_rate")
        patient, patient_headers = await _create_test_user(db, "primary_user")
        caregiver_ok, caregiver_ok_headers = await _create_test_user(db, "caregiver")
        caregiver_denied, caregiver_denied_headers = await _create_test_user(db, "caregiver")

        link_ok = FamilyLink(
            owner_id=patient.id,
            member_id=caregiver_ok.id,
            member_role="caregiver",
            status="active",
        )
        db.add(link_ok)
        await db.flush()
        db.add(LinkPermission(link_id=link_ok.id, category="reports", allowed=True))

        # Add readings + medication dose events so completeness reflects real persisted records
        db.add(
            HealthReading(
                user_id=patient.id,
                metric_code="heart_rate",
                measured_at=datetime.now(timezone.utc),
                value_num=74.0,
                unit="bpm",
                source_type="manual",
            )
        )
        med = Medication(user_id=patient.id, name="Metformin", quantity_on_hand=15, active=True)
        db.add(med)
        await db.flush()
        sched = MedicationSchedule(medication_id=med.id, dose_text="1 tab", times_local=["08:00"])
        db.add(sched)
        await db.flush()
        db.add(
            DoseEvent(
                schedule_id=sched.id,
                user_id=patient.id,
                due_at=datetime.now(timezone.utc),
                status="taken",
                acted_at=datetime.now(timezone.utc),
            )
        )
        await db.commit()

    try:
        # Candidate cannot generate reports themselves (only Admin and Caretaker)
        cand_gen = await client.post(
            "/api/v1/reports",
            headers=patient_headers,
            json={
                "kind": "weekly",
                "period_start": week_ago.isoformat(),
                "period_end": today.isoformat(),
                "language": "en",
            },
        )
        assert cand_gen.status_code == 403

        # Caretaker with reports consent generates a report for the patient
        gen_res = await client.post(
            "/api/v1/reports",
            headers=caregiver_ok_headers,
            json={
                "kind": "weekly",
                "period_start": week_ago.isoformat(),
                "period_end": today.isoformat(),
                "language": "en",
                "subject_id": patient.id,
            },
        )
        assert gen_res.status_code == 202
        report_id = gen_res.json()["data"]["report_id"]

        # Caretaker lists patient's reports via subject_id
        list_res = await client.get(f"/api/v1/reports?subject_id={patient.id}", headers=caregiver_ok_headers)
        assert list_res.status_code == 200
        reports = list_res.json()["data"]
        assert len(reports) == 1
        assert reports[0]["id"] == report_id
        assert reports[0]["completeness"]["total_readings"] == 1
        assert reports[0]["completeness"]["hr_samples"] == 1
        assert reports[0]["completeness"]["adherence_pct"] == 100.0

        # Unauthorized caregiver is blocked with 403
        denied_res = await client.get(f"/api/v1/reports?subject_id={patient.id}", headers=caregiver_denied_headers)
        assert denied_res.status_code == 403

        # Metadata download uses real API URL (never mock-storage)
        meta_res = await client.get(f"/api/v1/reports/{report_id}/download", headers=patient_headers)
        assert meta_res.status_code == 200
        meta = meta_res.json()["data"]
        assert "mock-storage" not in meta["download_url"]
        assert meta["download_url"].endswith(f"/reports/{report_id}/download?format=file")

        # File download returns real JSON attachment
        file_res = await client.get(f"/api/v1/reports/{report_id}/download?format=file", headers=patient_headers)
        assert file_res.status_code == 200
        assert "attachment;" in file_res.headers.get("content-disposition", "")
        payload = json.loads(file_res.text)
        assert payload["report_id"] == report_id
        assert payload["completeness"]["total_readings"] == 1
        assert len(payload["readings"]) == 1
    finally:
        async with AsyncSessionLocal() as db:
            for uid in (patient.id, caregiver_ok.id, caregiver_denied.id):
                u = (await db.execute(select(User).where(User.id == uid))).scalar_one_or_none()
                if u:
                    await db.delete(u)
            await db.commit()


@pytest.mark.asyncio
async def test_medication_refill_allows_consented_caregiver_and_blocks_unauthorized(client: httpx.AsyncClient):
    async with AsyncSessionLocal() as db:
        patient, _ = await _create_test_user(db, "primary_user")
        caregiver_ok, caregiver_ok_headers = await _create_test_user(db, "caregiver")
        caregiver_denied, caregiver_denied_headers = await _create_test_user(db, "caregiver")

        link = FamilyLink(
            owner_id=patient.id,
            member_id=caregiver_ok.id,
            member_role="caregiver",
            status="active",
        )
        db.add(link)
        await db.flush()
        db.add(LinkPermission(link_id=link.id, category="medication", allowed=True))

        med = Medication(user_id=patient.id, name="Amlodipine", quantity_on_hand=10, active=True)
        db.add(med)
        await db.commit()
        med_id = med.id

    try:
        # Unauthorized caregiver cannot refill
        denied = await client.post(
            f"/api/v1/medications/{med_id}/refill",
            headers=caregiver_denied_headers,
            json={"quantity": 30},
        )
        assert denied.status_code == 403

        # Consented caregiver can log +30 refill
        ok = await client.post(
            f"/api/v1/medications/{med_id}/refill",
            headers=caregiver_ok_headers,
            json={"quantity": 30},
        )
        assert ok.status_code == 200
        assert ok.json()["data"]["quantity_on_hand"] == 40
    finally:
        async with AsyncSessionLocal() as db:
            for uid in (patient.id, caregiver_ok.id, caregiver_denied.id):
                u = (await db.execute(select(User).where(User.id == uid))).scalar_one_or_none()
                if u:
                    await db.delete(u)
            await db.commit()


@pytest.mark.asyncio
async def test_dpdp_data_export_download_returns_persisted_user_records(client: httpx.AsyncClient):
    async with AsyncSessionLocal() as db:
        await _ensure_metric_type(db, "heart_rate")
        user, headers = await _create_test_user(db, "primary_user")
        db.add(
            HealthReading(
                user_id=user.id,
                metric_code="heart_rate",
                measured_at=datetime.now(timezone.utc),
                value_num=68.0,
                unit="bpm",
                source_type="manual",
            )
        )
        await db.commit()

    try:
        job_res = await client.post("/api/v1/users/me/data-export", headers=headers)
        assert job_res.status_code == 202
        job = job_res.json()["data"]
        assert job["status"] == "ready"
        assert job["download_url"] == "/api/v1/users/me/data-export/download"

        dl_res = await client.get("/api/v1/users/me/data-export/download", headers=headers)
        assert dl_res.status_code == 200
        assert "attachment;" in dl_res.headers.get("content-disposition", "")
        archive = json.loads(dl_res.text)
        assert archive["compliance"] == "DPDP Act 2023 Portable Health Record Export"
        assert archive["account"]["id"] == user.id
        assert len(archive["health_readings"]) == 1
        assert archive["health_readings"][0]["value"] == 68.0
    finally:
        async with AsyncSessionLocal() as db:
            u = (await db.execute(select(User).where(User.id == user.id))).scalar_one_or_none()
            if u:
                await db.delete(u)
            await db.commit()
