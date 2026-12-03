import secrets
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy import select

from src.core.config import Settings, settings
from src.core.database import AsyncSessionLocal
from src.core.models import FamilyInvitation, OtpChallenge, Session
from src.modules.auth.service import OtpDispatcher


def test_production_settings_validation():
    # Reject empty SECRET_KEY in production
    with pytest.raises(ValidationError):
        Settings(_env_file=None, ENVIRONMENT="production", DEBUG=False, SECRET_KEY="")

    # Reject short or insecure placeholder keys
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            ENVIRONMENT="production",
            DEBUG=False,
            SECRET_KEY="super-secret-key-for-health-system-monitoring-32chars",
        )

    with pytest.raises(ValidationError):
        Settings(_env_file=None, ENVIRONMENT="production", DEBUG=False, SECRET_KEY="short-key")

    # Reject DEBUG=True in production
    valid_secret = secrets.token_urlsafe(32)
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            ENVIRONMENT="production",
            DEBUG=True,
            SECRET_KEY=valid_secret,
        )

    # Reject wildcard '*' from cors_origins even if accidentally configured
    prod_settings = Settings(
        _env_file=None,
        ENVIRONMENT="production",
        DEBUG=False,
        SECRET_KEY=valid_secret,
        ALLOWED_ORIGINS="*, https://app.example.com/ , http://localhost:3000",
    )
    assert prod_settings.cors_origins == ["https://app.example.com", "http://localhost:3000"]
    assert "*" not in prod_settings.cors_origins


@pytest.mark.asyncio
async def test_cors_enforces_allowed_origins(client: AsyncClient):
    allowed = settings.cors_origins[0] if settings.cors_origins else "http://localhost:3000"

    ok_res = await client.options(
        "/healthz",
        headers={
            "Origin": allowed,
            "Access-Control-Request-Method": "GET",
        },
    )
    assert ok_res.headers.get("access-control-allow-origin") == allowed
    assert ok_res.headers.get("access-control-allow-credentials") == "true"

    blocked_res = await client.options(
        "/healthz",
        headers={
            "Origin": "https://malicious-origin.example.net",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert "access-control-allow-origin" not in blocked_res.headers


@pytest.mark.asyncio
async def test_persistent_otp_attempts_expiry_and_single_use(client: AsyncClient, monkeypatch):
    sent_otps: dict[str, str] = {}

    async def capture_otp(contact: str, code: str, purpose: str, language: str = "en") -> None:
        sent_otps[f"{purpose}:{contact}"] = code

    monkeypatch.setattr(OtpDispatcher, "send_otp", capture_otp)

    email = f"sec_otp_{uuid.uuid4().hex[:10]}@example.com"
    test_secret = f"TestSec!{uuid.uuid4().hex[:12]}"

    reg_res = await client.post(
        "/api/v1/auth/register",
        json={
            "contact": email,
            "language": "en",
            "consent": {"health_data": True, "version": "1.0"},
            "password": test_secret,
        },
    )
    assert reg_res.status_code == 202
    reg_body = reg_res.json()["data"]
    reg_id = reg_body["registration_id"]
    assert "otp" not in reg_body
    real_code = sent_otps[f"register:{email}"]
    assert len(real_code) == 6 and real_code.isdigit()

    # Verify challenge exists persistently in DB (fresh session, not in-memory only)
    async with AsyncSessionLocal() as db:
        ch = (await db.execute(select(OtpChallenge).where(OtpChallenge.id == reg_id))).scalar_one_or_none()
        assert ch is not None
        assert ch.purpose == "register"
        assert ch.consumed_at is None

    # Fixed demo code must fail (unless mathematically collided, use alternate wrong code)
    wrong_code = "123456" if real_code != "123456" else "654321"
    for _ in range(5):
        bad_res = await client.post(
            "/api/v1/auth/verify-otp",
            json={"registration_id": reg_id, "code": wrong_code, "password": test_secret},
        )
        assert bad_res.status_code == 400
        assert bad_res.json()["error"]["code"] == "invalid_otp"

    # 6th attempt is blocked even with the real code
    locked_res = await client.post(
        "/api/v1/auth/verify-otp",
        json={"registration_id": reg_id, "code": real_code, "password": test_secret},
    )
    assert locked_res.status_code == 429
    assert locked_res.json()["error"]["code"] == "otp_attempts_exceeded"

    # Expired OTP challenge must return 410 Gone
    reg_res2 = await client.post(
        "/api/v1/auth/register",
        json={
            "contact": email,
            "language": "en",
            "consent": {"health_data": True, "version": "1.0"},
            "password": test_secret,
        },
    )
    assert reg_res2.status_code == 202
    reg_id2 = reg_res2.json()["data"]["registration_id"]
    code2 = sent_otps[f"register:{email}"]

    async with AsyncSessionLocal() as db:
        ch2 = (await db.execute(select(OtpChallenge).where(OtpChallenge.id == reg_id2))).scalar_one()
        ch2.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        await db.commit()

    exp_res = await client.post(
        "/api/v1/auth/verify-otp",
        json={"registration_id": reg_id2, "code": code2, "password": test_secret},
    )
    assert exp_res.status_code == 410
    assert exp_res.json()["error"]["code"] == "otp_expired"

    # Fresh registration succeeds once and cannot be replayed
    reg_res3 = await client.post(
        "/api/v1/auth/register",
        json={
            "contact": email,
            "language": "en",
            "consent": {"health_data": True, "version": "1.0"},
            "password": test_secret,
        },
    )
    assert reg_res3.status_code == 202
    reg_id3 = reg_res3.json()["data"]["registration_id"]
    code3 = sent_otps[f"register:{email}"]

    ok_res = await client.post(
        "/api/v1/auth/verify-otp",
        json={"registration_id": reg_id3, "code": code3, "password": test_secret},
    )
    assert ok_res.status_code == 201

    replay_res = await client.post(
        "/api/v1/auth/verify-otp",
        json={"registration_id": reg_id3, "code": code3, "password": test_secret},
    )
    assert replay_res.status_code == 400
    assert replay_res.json()["error"]["code"] == "invalid_registration"


@pytest.mark.asyncio
async def test_login_otp_and_logout_revokes_access_and_refresh_sessions(client: AsyncClient, monkeypatch):
    sent_otps: dict[str, str] = {}

    async def capture_otp(contact: str, code: str, purpose: str, language: str = "en") -> None:
        sent_otps[f"{purpose}:{contact}"] = code

    monkeypatch.setattr(OtpDispatcher, "send_otp", capture_otp)

    email = f"sec_logout_{uuid.uuid4().hex[:10]}@example.com"
    test_secret = f"TestLog!{uuid.uuid4().hex[:12]}"

    reg_res = await client.post(
        "/api/v1/auth/register",
        json={
            "contact": email,
            "language": "en",
            "consent": {"health_data": True, "version": "1.0"},
            "password": test_secret,
        },
    )
    assert reg_res.status_code == 202
    reg_id = reg_res.json()["data"]["registration_id"]
    ver_res = await client.post(
        "/api/v1/auth/verify-otp",
        json={"registration_id": reg_id, "code": sent_otps[f"register:{email}"], "password": test_secret},
    )
    assert ver_res.status_code == 201

    # Request login OTP
    otp_req = await client.post("/api/v1/auth/login/otp", json={"contact": email, "language": "en"})
    assert otp_req.status_code == 202
    challenge_id = otp_req.json()["data"]["challenge_id"]
    login_code = sent_otps[f"login:{email}"]

    # Reject wrong OTP (including demo '123456')
    wrong_otp = "123456" if login_code != "123456" else "654321"
    bad_login = await client.post(
        "/api/v1/auth/login",
        json={"contact": email, "otp": wrong_otp, "challenge_id": challenge_id},
    )
    assert bad_login.status_code == 401

    # Login with valid OTP challenge
    ok_login = await client.post(
        "/api/v1/auth/login",
        json={"contact": email, "otp": login_code, "challenge_id": challenge_id},
    )
    assert ok_login.status_code == 200
    login_data = ok_login.json()["data"]
    access_token = login_data["access_token"]
    refresh_token = login_data["refresh_token"]
    headers = {"Authorization": f"Bearer {access_token}"}

    # Verify authenticated API works before logout
    before_me = await client.get("/api/v1/family/links", headers=headers)
    assert before_me.status_code == 200

    # Logout and revoke active session + refresh token
    logout_res = await client.post(
        "/api/v1/auth/logout",
        headers=headers,
        json={"refresh_token": refresh_token},
    )
    assert logout_res.status_code == 204

    # Access token from the logged-out session must immediately be rejected
    after_me = await client.get("/api/v1/family/links", headers=headers)
    assert after_me.status_code == 401
    assert after_me.json()["error"]["code"] == "session_revoked"

    # Refresh token from the logged-out session must also fail
    ref_after = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert ref_after.status_code == 401

    # Confirm DB session row for this access session has revoked_at populated
    from src.core.security import decode_token

    logged_out_sid = decode_token(access_token)["sid"]
    async with AsyncSessionLocal() as db:
        sess_row = (
            await db.execute(select(Session).where(Session.id == logged_out_sid))
        ).scalar_one_or_none()
        assert sess_row is not None
        assert sess_row.revoked_at is not None


@pytest.mark.asyncio
async def test_persistent_family_invitations_and_role_restrictions(client: AsyncClient, monkeypatch):
    sent_otps: dict[str, str] = {}

    async def capture_otp(contact: str, code: str, purpose: str, language: str = "en") -> None:
        sent_otps[f"{purpose}:{contact}"] = code

    monkeypatch.setattr(OtpDispatcher, "send_otp", capture_otp)

    async def create_user_and_token(tag: str):
        email = f"sec_{tag}_{uuid.uuid4().hex[:8]}@example.com"
        pwd = f"SecUser!{uuid.uuid4().hex[:10]}"
        r = await client.post(
            "/api/v1/auth/register",
            json={"contact": email, "language": "en", "consent": {"health_data": True}, "password": pwd},
        )
        assert r.status_code == 202
        rid = r.json()["data"]["registration_id"]
        v = await client.post(
            "/api/v1/auth/verify-otp",
            json={"registration_id": rid, "code": sent_otps[f"register:{email}"], "password": pwd},
        )
        assert v.status_code == 201
        d = v.json()["data"]
        return d["user"]["id"], {"Authorization": f"Bearer {d['access_token']}"}

    owner_id, owner_headers = await create_user_and_token("owner")
    member_id, member_headers = await create_user_and_token("member")

    # Cannot escalate to 'admin' via family invitation
    escalate_res = await client.post(
        "/api/v1/family/invitations",
        headers=owner_headers,
        json={"contact": "attacker@example.com", "role": "admin", "permissions": ["vitals"]},
    )
    assert escalate_res.status_code == 400
    assert escalate_res.json()["error"]["code"] == "invalid_invite_role"

    # Valid family_member invitation persists in DB and works across requests
    inv_res = await client.post(
        "/api/v1/family/invitations",
        headers=owner_headers,
        json={"contact": "relative@example.com", "role": "family_member", "permissions": ["vitals"]},
    )
    assert inv_res.status_code == 201
    inv_token = inv_res.json()["data"]["invitation_token"]

    async with AsyncSessionLocal() as db:
        stored = (
            await db.execute(select(FamilyInvitation).where(FamilyInvitation.owner_id == owner_id))
        ).scalars().all()
        assert len(stored) == 1
        assert stored[0].accepted_at is None
        assert stored[0].role == "family_member"

    # Accept invitation as member
    acc_res = await client.post(f"/api/v1/family/invitations/{inv_token}/accept", headers=member_headers)
    assert acc_res.status_code == 200
    assert acc_res.json()["data"]["status"] == "active"

    # Re-accepting the same single-use invitation must fail
    reaccept_res = await client.post(f"/api/v1/family/invitations/{inv_token}/accept", headers=member_headers)
    assert reaccept_res.status_code == 400
    assert reaccept_res.json()["error"]["code"] == "invalid_invitation"

    # Expired invitation returns 410 Gone
    inv_exp_res = await client.post(
        "/api/v1/family/invitations",
        headers=owner_headers,
        json={"contact": "expired@example.com", "role": "caregiver", "permissions": ["vitals"]},
    )
    assert inv_exp_res.status_code == 201
    exp_token = inv_exp_res.json()["data"]["invitation_token"]

    async with AsyncSessionLocal() as db:
        invs = (
            await db.execute(
                select(FamilyInvitation)
                .where(FamilyInvitation.owner_id == owner_id, FamilyInvitation.contact == "expired@example.com")
            )
        ).scalars().all()
        for inv in invs:
            inv.expires_at = datetime.now(timezone.utc) - timedelta(hours=1)
        await db.commit()

    exp_acc = await client.post(f"/api/v1/family/invitations/{exp_token}/accept", headers=member_headers)
    assert exp_acc.status_code == 410
    assert exp_acc.json()["error"]["code"] == "invitation_expired"

    # RBAC check: newly granted family_member cannot search patients (only admin/caregiver can)
    search_forbidden = await client.get("/api/v1/family/patients/search", headers=member_headers)
    assert search_forbidden.status_code == 403


@pytest.mark.asyncio
async def test_rbac_preserved_across_admin_caretaker_candidate(
    client: AsyncClient,
    admin_headers: dict,
    caretaker1_headers: dict,
    candidate1_headers: dict,
):
    admin_search = await client.get("/api/v1/family/patients/search", headers=admin_headers)
    assert admin_search.status_code == 200

    caretaker_search = await client.get("/api/v1/family/patients/search", headers=caretaker1_headers)
    assert caretaker_search.status_code == 200

    candidate_search = await client.get("/api/v1/family/patients/search", headers=candidate1_headers)
    assert candidate_search.status_code == 403
