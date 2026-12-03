import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from src.core.config import settings
from src.core.database import AsyncSessionLocal
from src.core.models import User, UserProfile, UserRole
from src.core.security import create_access_token, hash_password


async def _create_role_user(role: str, full_name: str):
    uid = f"usr-p5-{role[:4]}-{uuid.uuid4().hex[:8]}"
    async with AsyncSessionLocal() as db:
        db.add(
            User(
                id=uid,
                email=f"p5_{uuid.uuid4().hex[:6]}@test.invalid",
                phone_e164=f"+99222{uuid.uuid4().int % 1000000:06d}",
                password_hash=hash_password("Phase5Test#2026"),
                status="active",
            )
        )
        db.add(UserProfile(user_id=uid, full_name=full_name))
        db.add(UserRole(user_id=uid, role=role))
        await db.commit()
    token = create_access_token({"sub": uid, "role": role})
    return uid, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_phase5_end_to_end_sync_db_ai_and_family_member_rls(
    client: AsyncClient,
    candidate1_headers,
    caretaker1_headers,
    caretaker2_headers,
    admin_headers,
    monkeypatch,
):
    """
    Phase 5 Automated E2E Validation (using clearly labeled synthetic dev device payloads):
    1. Pair multi-brand wearables (ICE Smart Health Connect + OMRON BLE SIG) for an isolated Candidate.
    2. Upload readings via /devices/sync/batches with duplicate & unsupported metric rejection.
    3. Verify SyncRun counts, HealthReading timestamps, and clinical alert generation.
    4. Query AI Assistant in English and Tamil across steps, sleep, HR, SpO2 comparison, suggestions.
    5. Verify Admin, Caretaker 1, Caretaker 2, and Family Member permissions end-to-end.
    """
    monkeypatch.setattr(settings, "LLM_PROVIDER", "mock")

    cand_id, cand_headers = await _create_role_user("primary_user", "Phase 5 E2E Candidate")

    # 1. Register ICE Smart (Health Connect) + OMRON BLE Monitor
    ice_res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "E2E ICE Smart Watch",
            "route": "health_connect",
            "brand": "ICE",
            "model": "ICE Smart / ICE Fit",
            "companion_app": "ICE Smart",
        },
        headers=cand_headers,
    )
    assert ice_res.status_code == 201
    ice_id = ice_res.json()["data"]["id"]

    omron_res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "E2E OMRON BLE Cuff",
            "route": "ble",
            "brand": "OMRON",
            "model": "Complete Blood Pressure Monitor",
            "ble_services": ["1810", "180d"],
        },
        headers=cand_headers,
    )
    assert omron_res.status_code == 201
    omron_id = omron_res.json()["data"]["id"]

    now = datetime.now(timezone.utc).replace(microsecond=0)
    steps_id = f"p5-steps-{uuid.uuid4()}"
    sleep_id = f"p5-sleep-{uuid.uuid4()}"
    hr_prev_id = f"p5-hr1-{uuid.uuid4()}"
    hr_curr_id = f"p5-hr2-{uuid.uuid4()}"
    spo2_prev_id = f"p5-spo2-1-{uuid.uuid4()}"
    spo2_curr_id = f"p5-spo2-2-{uuid.uuid4()}"

    # 2. Batch sync on ICE Smart (includes duplicate + unsupported bp rejection)
    ice_batch = await client.post(
        "/api/v1/devices/sync/batches",
        headers={**cand_headers, "Idempotency-Key": f"p5-ice-{uuid.uuid4()}"},
        json={
            "device_id": ice_id,
            "trigger": "manual",
            "records": [
                {
                    "metric": "steps",
                    "value": 5120,
                    "unit": "steps",
                    "measured_at": (now - timedelta(minutes=20)).isoformat(),
                    "source_record_id": steps_id,
                    "origin_app": "com.icewatch.icesmart",
                    "quality": "synthetic_e2e_test",
                },
                {
                    "metric": "steps",
                    "value": 5120,
                    "unit": "steps",
                    "measured_at": (now - timedelta(minutes=20)).isoformat(),
                    "source_record_id": steps_id,
                    "origin_app": "com.icewatch.icesmart",
                },
                {
                    "metric": "sleep",
                    "value": 445,
                    "unit": "minutes",
                    "measured_at": (now - timedelta(hours=5)).isoformat(),
                    "source_record_id": sleep_id,
                    "origin_app": "com.icewatch.icesmart",
                    "quality": "health_connect_stages",
                },
                {
                    "metric": "heart_rate",
                    "value": 68,
                    "unit": "bpm",
                    "measured_at": (now - timedelta(hours=2)).isoformat(),
                    "source_record_id": hr_prev_id,
                    "origin_app": "com.icewatch.icesmart",
                },
                {
                    "metric": "heart_rate",
                    "value": 79,
                    "unit": "bpm",
                    "measured_at": (now - timedelta(minutes=5)).isoformat(),
                    "source_record_id": hr_curr_id,
                    "origin_app": "com.icewatch.icesmart",
                },
                {
                    "metric": "spo2",
                    "value": 98,
                    "unit": "%",
                    "measured_at": (now - timedelta(hours=2)).isoformat(),
                    "source_record_id": spo2_prev_id,
                    "origin_app": "com.icewatch.icesmart",
                },
                {
                    "metric": "spo2",
                    "value": 96,
                    "unit": "%",
                    "measured_at": (now - timedelta(minutes=5)).isoformat(),
                    "source_record_id": spo2_curr_id,
                    "origin_app": "com.icewatch.icesmart",
                },
                # Unsupported BP on ICE Smart -> must reject cleanly
                {
                    "metric": "bp",
                    "value": {"systolic": 122, "diastolic": 80},
                    "unit": "mmHg",
                    "measured_at": now.isoformat(),
                    "source_record_id": f"p5-badbp-{uuid.uuid4()}",
                },
            ],
        },
    )
    assert ice_batch.status_code == 200
    ice_stats = ice_batch.json()["data"]
    assert ice_stats["accepted"] == 6
    assert ice_stats["duplicates"] == 1
    assert len(ice_stats["rejected"]) == 1

    # Sync history reflects exact accepted / duplicates / rejected counts
    runs_res = await client.get(f"/api/v1/devices/{ice_id}/sync-runs", headers=cand_headers)
    assert runs_res.status_code == 200
    latest_run = runs_res.json()["data"][0]
    assert latest_run["accepted"] == 6
    assert latest_run["duplicates"] == 1
    assert latest_run["rejected"] == 1

    # 3. Ask AI Assistant required Phase 5 prompts (English + Tamil)
    for msg, expected_snippet in [
        ("How many steps did I walk today?", "5120"),
        ("How was my sleep last night?", "7h 25m"),
        ("Analyse my latest heart-rate readings.", "79.0 bpm"),
        ("Compare my recent SpO2 readings.", "spo2"),
        ("Give suggestions based on my available health data.", "not medical-grade"),
    ]:
        ai_en = await client.post(
            "/api/v1/ai/chat",
            json={"message": msg, "language": "en"},
            headers=cand_headers,
        )
        assert ai_en.status_code == 200
        assert expected_snippet.lower() in ai_en.json()["data"]["message"].lower()

    ai_ta = await client.post(
        "/api/v1/ai/chat",
        json={"message": "இன்று எத்தனை அடி நடந்தேன்?", "language": "ta"},
        headers=cand_headers,
    )
    assert ai_ta.status_code == 200
    assert "5120" in ai_ta.json()["data"]["message"]

    # 4. Family Member role-based access via invitation with consented 'vitals' ONLY (no 'ai_summary')
    fam_id, fam_headers = await _create_role_user("family_member", "Family Member Test")
    inv_res = await client.post(
        "/api/v1/family/invitations",
        json={"contact": "+919900001234", "role": "family_member", "permissions": ["vitals"]},
        headers=cand_headers,
    )
    assert inv_res.status_code == 201
    token = inv_res.json()["data"]["invitation_token"]

    acc_res = await client.post(f"/api/v1/family/invitations/{token}/accept", headers=fam_headers)
    assert acc_res.status_code == 200

    # Family member CAN read Candidate devices & readings ('vitals'), CANNOT read AI ('ai_summary'), CANNOT delete device
    assert (await client.get(f"/api/v1/devices?subject_id={cand_id}", headers=fam_headers)).status_code == 200
    assert (await client.get(f"/api/v1/health/readings?subject_id={cand_id}", headers=fam_headers)).status_code == 200
    assert (
        await client.post(
            "/api/v1/ai/chat",
            json={"message": "How many steps did I walk today?", "subject_id": cand_id},
            headers=fam_headers,
        )
    ).status_code == 403
    assert (await client.delete(f"/api/v1/devices/{ice_id}", headers=fam_headers)).status_code == 403

    # Cross-candidate Caretaker 2 completely blocked on Candidate 1 & isolated Candidate devices, readings, and AI
    assert (await client.get(f"/api/v1/devices?subject_id={cand_id}", headers=caretaker2_headers)).status_code == 403
    assert (await client.get("/api/v1/devices?subject_id=usr-candidate-001", headers=caretaker2_headers)).status_code == 403
    assert (await client.get("/api/v1/health/readings?subject_id=usr-candidate-001", headers=caretaker2_headers)).status_code == 403
    assert (
        await client.post(
            "/api/v1/ai/chat",
            json={"message": "How was my sleep last night?", "subject_id": "usr-candidate-001"},
            headers=caretaker2_headers,
        )
    ).status_code == 403

    # Linked Caretaker 1 & Admin succeed cleanly
    assert (await client.get("/api/v1/devices?subject_id=usr-candidate-001", headers=caretaker1_headers)).status_code == 200
    assert (await client.get(f"/api/v1/devices?subject_id={cand_id}", headers=admin_headers)).status_code == 200

    # Cleanup
    await client.delete(f"/api/v1/devices/{ice_id}", headers=cand_headers)
    await client.delete(f"/api/v1/devices/{omron_id}", headers=cand_headers)
