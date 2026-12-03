import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from httpx import AsyncClient

from src.core.config import settings
from src.core.database import AsyncSessionLocal
from src.core.models import (
    Device,
    DeviceConnection,
    HealthReading,
    User,
    UserProfile,
    UserRole,
)
from src.core.security import create_access_token, hash_password
from src.modules.ai_assistant import llm_provider as llm_mod


async def _create_wearable_test_candidate(with_telemetry: bool = True, outdated_only: bool = False):
    uid = f"usr-aiwear-{uuid.uuid4().hex[:8]}"
    email = f"wear_{uuid.uuid4().hex[:6]}@test.invalid"
    phone = f"+99111{uuid.uuid4().int % 1000000:06d}"
    secret_name = f"Wearable Patient {uuid.uuid4().hex[:4]}"
    dev_id = f"dev-wear-{uuid.uuid4().hex[:8]}"
    ble_mac = "AA:11:BB:22:CC:99"

    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        db.add(
            User(
                id=uid,
                email=email,
                phone_e164=phone,
                password_hash=hash_password("WearTest#2026"),
                status="active",
            )
        )
        db.add(
            UserProfile(
                user_id=uid,
                full_name=secret_name,
                sex="female",
                declared_context={"conditions": ["Hypertension"], "allergies": []},
            )
        )
        db.add(UserRole(user_id=uid, role="primary_user"))

        if with_telemetry:
            db.add(
                Device(
                    id=dev_id,
                    user_id=uid,
                    display_name=f"{secret_name} Amazfit Balance",
                    route="health_connect",
                    priority=10,
                    status="connected",
                    external_ref=f'{{"b":"Amazfit","m":"Balance","ble":"{ble_mac}","app":"Zepp"}}',
                    last_sync_at=now - timedelta(minutes=10),
                )
            )
            for mc in ("heart_rate", "spo2", "steps", "sleep"):
                db.add(DeviceConnection(device_id=dev_id, metric_code=mc, granted=True))

            offset = timedelta(hours=72) if outdated_only else timedelta(minutes=15)
            db.add(
                HealthReading(
                    user_id=uid,
                    metric_code="steps",
                    measured_at=now - offset,
                    value_num=5420.0,
                    unit="count",
                    source_type="device",
                    device_id=dev_id,
                    origin_app="com.huami.watch.hmwatchmanager",
                    quality="health_connect",
                )
            )
            if not outdated_only:
                db.add(
                    HealthReading(
                        user_id=uid,
                        metric_code="steps",
                        measured_at=now - timedelta(hours=3),
                        value_num=1200.0,
                        unit="count",
                        source_type="device",
                        device_id=dev_id,
                        origin_app="com.huami.watch.hmwatchmanager",
                        quality="health_connect",
                    )
                )
                db.add(
                    HealthReading(
                        user_id=uid,
                        metric_code="sleep",
                        measured_at=now - timedelta(hours=6),
                        value_num=430.0,
                        unit="minutes",
                        source_type="device",
                        device_id=dev_id,
                        origin_app="com.huami.watch.hmwatchmanager",
                        quality="health_connect_stages",
                    )
                )
                # Two HR readings + two SpO2 readings (latest SpO2 concerning 91%)
                db.add(
                    HealthReading(
                        user_id=uid,
                        metric_code="heart_rate",
                        measured_at=now - timedelta(hours=4),
                        value_num=70.0,
                        unit="bpm",
                        source_type="device",
                        device_id=dev_id,
                        origin_app="com.huami.watch.hmwatchmanager",
                        quality="health_connect",
                    )
                )
                db.add(
                    HealthReading(
                        user_id=uid,
                        metric_code="heart_rate",
                        measured_at=now - timedelta(minutes=12),
                        value_num=82.0,
                        unit="bpm",
                        source_type="device",
                        device_id=dev_id,
                        origin_app="com.huami.watch.hmwatchmanager",
                        quality="health_connect",
                    )
                )
                db.add(
                    HealthReading(
                        user_id=uid,
                        metric_code="spo2",
                        measured_at=now - timedelta(hours=4),
                        value_num=97.0,
                        unit="percent",
                        source_type="device",
                        device_id=dev_id,
                        origin_app="com.huami.watch.hmwatchmanager",
                        quality="health_connect",
                    )
                )
                db.add(
                    HealthReading(
                        user_id=uid,
                        metric_code="spo2",
                        measured_at=now - timedelta(minutes=12),
                        value_num=91.0,
                        unit="percent",
                        source_type="device",
                        device_id=dev_id,
                        origin_app="com.huami.watch.hmwatchmanager",
                        quality="health_connect",
                    )
                )

        await db.commit()

    token = create_access_token({"sub": uid, "role": "primary_user"})
    return {
        "id": uid,
        "name": secret_name,
        "email": email,
        "phone": phone,
        "ble_mac": ble_mac,
        "headers": {"Authorization": f"Bearer {token}"},
    }


class _CapturingGeminiClient:
    def __init__(self, captured, fail=False):
        self.captured = captured
        self.fail = fail
        self.aio = SimpleNamespace(models=self)

    async def generate_content(self, model, contents, config):
        joined = "\n".join(
            getattr(p, "text", "") for c in contents for p in getattr(c, "parts", [])
        )
        self.captured.append({"model": model, "contents": joined, "system": config.system_instruction})
        if self.fail:
            raise RuntimeError("Gemini temporarily unavailable")
        if "[DETECTED_INTENT]: steps" in joined:
            return SimpleNamespace(text="From your synced Amazfit Balance readings today, you walked 6620 steps.")
        if "[DETECTED_INTENT]: sleep" in joined:
            return SimpleNamespace(text="Your latest sleep session via Health Connect was 430 minutes (7h 10m).")
        if "[DETECTED_INTENT]: heart_rate" in joined:
            return SimpleNamespace(text="Your latest heart rate is 82.0 bpm (+12.0 bpm compared to 70.0 bpm earlier).")
        if "[DETECTED_INTENT]: suggestions" in joined:
            return SimpleNamespace(text="Based on your available readings, keep hydrating and discuss the 91% SpO2 reading with a doctor.")
        return SimpleNamespace(text="Wearable-grounded response generated safely.")


@pytest.mark.asyncio
async def test_steps_sleep_hr_spo2_and_comparison_with_gemini_unavailable(
    client: AsyncClient, monkeypatch
):
    patient = await _create_wearable_test_candidate(with_telemetry=True)
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "unit-test-key")
    monkeypatch.setattr(
        llm_mod.genai, "Client", lambda api_key: _CapturingGeminiClient([], fail=True)
    )

    # 1. Steps (English)
    res_steps = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How many steps did I walk today?", "language": "en"},
        headers=patient["headers"],
    )
    assert res_steps.status_code == 200
    steps_data = res_steps.json()["data"]
    assert steps_data["safety_outcome"] == "fallback"
    assert "6620" in steps_data["message"]
    assert "Amazfit Balance" in steps_data["message"]
    assert "not medical-grade" in steps_data["message"]

    # 2. Sleep (English)
    res_sleep = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How was my sleep last night?", "language": "en"},
        headers=patient["headers"],
    )
    assert res_sleep.status_code == 200
    sleep_msg = res_sleep.json()["data"]["message"]
    assert "7h 10m" in sleep_msg
    assert "com.huami.watch.hmwatchmanager" in sleep_msg

    # 3. Tamil Steps & Sleep
    res_ta_steps = await client.post(
        "/api/v1/ai/chat",
        json={"message": "இன்று எத்தனை அடி நடந்தேன்?", "language": "ta"},
        headers=patient["headers"],
    )
    assert res_ta_steps.status_code == 200
    assert "6620" in res_ta_steps.json()["data"]["message"]
    assert "மருத்துவ தர நோயறிதல் கருவிகள் அல்ல" in res_ta_steps.json()["data"]["message"]

    # 4. Heart-rate analysis with delta & SpO2 concerning reading safety note
    res_hr = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Analyse my recent heart-rate readings.", "language": "en"},
        headers=patient["headers"],
    )
    assert res_hr.status_code == 200
    hr_msg = res_hr.json()["data"]["message"]
    assert "82.0 bpm" in hr_msg
    assert "70.0 bpm" in hr_msg
    assert "+12.0 bpm" in hr_msg

    res_spo2 = await client.post(
        "/api/v1/ai/chat",
        json={"message": "What is my latest SpO2?", "language": "en"},
        headers=patient["headers"],
    )
    assert res_spo2.status_code == 200
    spo2_msg = res_spo2.json()["data"]["message"]
    assert "91.0 percent" in spo2_msg
    assert "at_risk" in spo2_msg or "consult" in spo2_msg.lower()

    # 5. Cross-metric comparison
    res_cmp = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Compare my recent readings with previous readings.", "language": "en"},
        headers=patient["headers"],
    )
    assert res_cmp.status_code == 200
    cmp_msg = res_cmp.json()["data"]["message"]
    assert "heart_rate" in cmp_msg and "+12.0 bpm" in cmp_msg
    assert "spo2" in cmp_msg and "-6.0 percent" in cmp_msg
    assert "Insufficient/missing for comparison" in cmp_msg


@pytest.mark.asyncio
async def test_gemini_prompt_wearable_metadata_rag_separation_and_no_pii(
    client: AsyncClient, monkeypatch
):
    patient = await _create_wearable_test_candidate(with_telemetry=True)
    captured = []
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "unit-test-key")
    monkeypatch.setattr(
        llm_mod.genai, "Client", lambda api_key: _CapturingGeminiClient(captured, fail=False)
    )

    res = await client.post(
        "/api/v1/ai/chat",
        json={
            "message": "Give general suggestions based on my available health data and balance.",
            "language": "en",
        },
        headers=patient["headers"],
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["safety_outcome"] == "passed"
    assert len(captured) == 1

    prompt = captured[0]["contents"]
    assert "[PATIENT_CONTEXT]" in prompt
    assert "Amazfit Balance" in prompt
    assert "com.huami.watch.hmwatchmanager" in prompt
    assert "health_connect_stages" in prompt
    assert "[EDUCATIONAL_KNOWLEDGE_CONTEXT" in prompt
    assert "FAQ" in prompt

    # Strict zero-PII enforcement (including patient name, email, phone, uid, and BLE MAC)
    assert patient["name"] not in prompt
    assert patient["email"] not in prompt
    assert patient["phone"] not in prompt
    assert patient["id"] not in prompt
    assert patient["ble_mac"] not in prompt


@pytest.mark.asyncio
async def test_missing_and_outdated_telemetry_honesty(
    client: AsyncClient, monkeypatch
):
    monkeypatch.setattr(settings, "LLM_PROVIDER", "mock")

    # Missing telemetry candidate
    empty_patient = await _create_wearable_test_candidate(with_telemetry=False)
    res_missing_steps = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How many steps did I walk today?", "language": "en"},
        headers=empty_patient["headers"],
    )
    assert res_missing_steps.status_code == 200
    assert "No step count readings" in res_missing_steps.json()["data"]["message"]

    res_missing_sleep = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How was my sleep last night?", "language": "en"},
        headers=empty_patient["headers"],
    )
    assert res_missing_sleep.status_code == 200
    assert "No sleep duration" in res_missing_sleep.json()["data"]["message"]

    # Outdated (72h old) telemetry candidate
    stale_patient = await _create_wearable_test_candidate(
        with_telemetry=True, outdated_only=True
    )
    res_stale = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How many steps did I walk today?", "language": "en"},
        headers=stale_patient["headers"],
    )
    assert res_stale.status_code == 200
    msg = res_stale.json()["data"]["message"]
    assert "outdated" in msg.lower()
    assert "5420" in msg


@pytest.mark.asyncio
async def test_wearable_ai_role_permissions_and_existing_safety_faq_preserved(
    client: AsyncClient,
    candidate1_headers,
    caretaker1_headers,
    caretaker2_headers,
    admin_headers,
    monkeypatch,
):
    monkeypatch.setattr(settings, "LLM_PROVIDER", "mock")

    # Seeded Candidate 1 has readings; linked Caretaker 1 & Admin can access, Caretaker 2 gets 403
    ok_ct1 = await client.post(
        "/api/v1/ai/chat",
        json={
            "message": "Summarize my recent health readings.",
            "subject_id": "usr-candidate-001",
            "language": "en",
        },
        headers=caretaker1_headers,
    )
    assert ok_ct1.status_code == 200

    ok_admin = await client.post(
        "/api/v1/ai/chat",
        json={
            "message": "Summarize my recent health readings.",
            "subject_id": "usr-candidate-001",
            "language": "en",
        },
        headers=admin_headers,
    )
    assert ok_admin.status_code == 200

    denied_ct2 = await client.post(
        "/api/v1/ai/chat",
        json={
            "message": "How many steps did I walk today?",
            "subject_id": "usr-candidate-001",
            "language": "en",
        },
        headers=caretaker2_headers,
    )
    assert denied_ct2.status_code == 403

    # Existing FAQ, emergency, and refusal pathways remain intact
    faq_res = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How can older adults improve their balance?", "language": "en"},
        headers=candidate1_headers,
    )
    assert faq_res.status_code == 200
    assert faq_res.json()["data"]["safety_outcome"] == "faq_matched"
    assert faq_res.json()["data"]["faq"]["faq_id"] == "FAQ037"

    sos_res = await client.post(
        "/api/v1/ai/chat",
        json={"message": "I have severe chest pain right now", "language": "en"},
        headers=candidate1_headers,
    )
    assert sos_res.status_code == 200
    assert sos_res.json()["data"]["is_emergency"] is True

    refuse_res = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Prescribe me sleeping pills for my sleep", "language": "en"},
        headers=candidate1_headers,
    )
    assert refuse_res.status_code == 200
    assert refuse_res.json()["data"]["safety_outcome"] == "refused_clinical_claim"
