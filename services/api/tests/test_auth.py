import pytest
from httpx import AsyncClient

@pytest.mark.asyncio
async def test_health_check(client: AsyncClient):
    response = await client.get("/healthz")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"

@pytest.mark.asyncio
async def test_login_success(client: AsyncClient):
    response = await client.post("/api/v1/auth/login", json={
        "contact": "candidate1@shms.health",
        "password": "Candidate1#2026"
    })
    assert response.status_code == 200
    res = response.json()
    assert "data" in res
    data = res["data"]
    assert "access_token" in data
    assert "refresh_token" in data
    assert data["role"] == "primary_user"
    assert data["full_name"] == "Candidate 1"

@pytest.mark.asyncio
async def test_login_invalid_password(client: AsyncClient):
    response = await client.post("/api/v1/auth/login", json={
        "contact": "candidate1@shms.health",
        "password": "WrongPassword!"
    })
    assert response.status_code == 401
    err = response.json()
    assert err["error"]["code"] == "invalid_credentials"

@pytest.mark.asyncio
async def test_refresh_token_rotation(client: AsyncClient):
    # 1. Login to get tokens
    login_res = await client.post("/api/v1/auth/login", json={
        "contact": "candidate1@shms.health",
        "password": "Candidate1#2026"
    })
    assert login_res.status_code == 200
    tokens = login_res.json()["data"]
    old_refresh = tokens["refresh_token"]

    # 2. Rotate refresh token
    ref_res = await client.post("/api/v1/auth/refresh", json={
        "refresh_token": old_refresh
    })
    assert ref_res.status_code == 200
    new_tokens = ref_res.json()["data"]
    assert new_tokens["refresh_token"] != old_refresh

    # 3. Old refresh token should now be rejected (token reuse protection)
    reused_res = await client.post("/api/v1/auth/refresh", json={
        "refresh_token": old_refresh
    })
    assert reused_res.status_code in [400, 401]

@pytest.mark.asyncio
async def test_account_lockout(client: AsyncClient, monkeypatch):
    import uuid
    from src.modules.auth.service import OtpDispatcher

    sent_otps = {}

    async def capture_otp(contact: str, code: str, purpose: str, language: str = "en") -> None:
        sent_otps[contact] = code

    monkeypatch.setattr(OtpDispatcher, "send_otp", capture_otp)

    # 1. Register and verify a new unique user
    email = f"test_lockout_{uuid.uuid4().hex[:8]}@example.com"
    reg_res = await client.post("/api/v1/auth/register", json={
        "contact": email,
        "language": "en",
        "consent": {"health_data": True, "version": "1.0"},
        "password": "MySecretPassword123!"
    })
    assert reg_res.status_code == 202
    reg_id = reg_res.json()["data"]["registration_id"]
    assert email in sent_otps

    verify_res = await client.post("/api/v1/auth/verify-otp", json={
        "registration_id": reg_id,
        "code": sent_otps[email],
        "password": "MySecretPassword123!"
    })
    assert verify_res.status_code == 201

    # 2. Attempt 5 wrong passwords
    for i in range(5):
        await client.post("/api/v1/auth/login", json={
            "contact": email,
            "password": f"WrongAttempt{i}!"
        })

    # 3. 6th attempt with correct password should be locked (423 Locked)
    locked_res = await client.post("/api/v1/auth/login", json={
        "contact": email,
        "password": "MySecretPassword123!"
    })
    assert locked_res.status_code == 423
    err = locked_res.json()
    assert err["error"]["code"] == "account_locked"
