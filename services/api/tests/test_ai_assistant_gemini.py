import asyncio
import uuid
from datetime import datetime, timezone, timedelta, date
from types import SimpleNamespace
import pytest
from httpx import AsyncClient

from src.core.config import settings
from src.core.database import AsyncSessionLocal
from src.core.models import (
    User, UserProfile, UserRole, HealthReading, Medication,
    MedicationSchedule, DoseEvent
)
from src.core.security import hash_password, create_access_token, decode_token
from src.modules.ai_assistant import llm_provider as llm_mod


async def _create_synthetic_patient(with_data: bool = True):
    """Creates an isolated synthetic test patient with zero real PII."""
    uid = f"usr-synth-{uuid.uuid4().hex[:8]}"
    email = f"synth_{uuid.uuid4().hex[:6]}@test.invalid"
    phone = f"+99000{uuid.uuid4().int % 1000000:06d}"
    secret_name = f"Synthetic Patient {uuid.uuid4().hex[:4]}"

    async with AsyncSessionLocal() as db:
        db.add(User(
            id=uid,
            email=email,
            phone_e164=phone,
            password_hash=hash_password("SyntheticTest#2026"),
            status="active",
        ))
        db.add(UserProfile(
            user_id=uid,
            full_name=secret_name,
            sex="female",
            declared_context={"conditions": ["Hypertension"], "allergies": []},
        ))
        db.add(UserRole(user_id=uid, role="primary_user"))

        if with_data:
            now = datetime.now(timezone.utc)
            db.add(HealthReading(
                user_id=uid,
                metric_code="bp",
                measured_at=now - timedelta(minutes=30),
                value_json={"systolic": 132, "diastolic": 84},
                unit="mmHg",
                source_type="manual",
            ))
            db.add(HealthReading(
                user_id=uid,
                metric_code="heart_rate",
                measured_at=now - timedelta(minutes=20),
                value_num=78.0,
                unit="bpm",
                source_type="device",
            ))
            db.add(HealthReading(
                user_id=uid,
                metric_code="spo2",
                measured_at=now - timedelta(minutes=10),
                value_num=97.0,
                unit="percent",
                source_type="device",
            ))

            med_id = f"med-{uuid.uuid4().hex[:8]}"
            sched_id = f"sched-{uuid.uuid4().hex[:8]}"
            db.add(Medication(
                id=med_id,
                user_id=uid,
                name="SynthMedAlpha",
                strength_text="10 mg",
                form="tablet",
                start_date=date.today(),
                active=True,
            ))
            db.add(MedicationSchedule(
                id=sched_id,
                medication_id=med_id,
                dose_text="1 tablet",
                times_local=["08:00", "20:00"],
                days_of_week=[0, 1, 2, 3, 4, 5, 6],
                tz="Asia/Kolkata",
            ))
            db.add(DoseEvent(
                schedule_id=sched_id,
                user_id=uid,
                due_at=datetime(now.year, now.month, now.day, 8, 0, tzinfo=timezone.utc),
                status="pending",
            ))

        await db.commit()

    token = create_access_token({"sub": uid, "role": "primary_user"})
    return {
        "id": uid,
        "name": secret_name,
        "email": email,
        "phone": phone,
        "headers": {"Authorization": f"Bearer {token}"},
    }


class _FakeAsyncModels:
    def __init__(self, recorder, mode="ok"):
        self.recorder = recorder
        self.mode = mode

    async def generate_content(self, model, contents, config):
        prompt_texts = []
        for c in contents:
            for p in getattr(c, "parts", []):
                prompt_texts.append(getattr(p, "text", ""))
        joined = "\n".join(prompt_texts)
        self.recorder.append({"model": model, "contents": joined, "system": config.system_instruction})

        if self.mode == "timeout":
            raise asyncio.TimeoutError()
        if self.mode == "empty":
            return SimpleNamespace(text="")
        if self.mode == "error":
            raise RuntimeError("Simulated upstream failure")

        # Produce distinct context-aware synthetic replies from prompt contents
        if "[DETECTED_INTENT]: medication_schedule" in joined:
            if "No active medications or schedules recorded" in joined:
                return SimpleNamespace(text="No active medication schedule is recorded in your profile.")
            return SimpleNamespace(text="Your active medication schedule today is SynthMedAlpha 10 mg (1 tablet at 08:00, 20:00).")
        if "[DETECTED_INTENT]: medications_list" in joined:
            return SimpleNamespace(text="Recorded medicine in your profile: SynthMedAlpha (10 mg, tablet).")
        if "[DETECTED_INTENT]: health_summary" in joined:
            if "bp: Not recorded" in joined and "heart_rate: Not recorded" in joined:
                return SimpleNamespace(text="No recent blood pressure, heart rate, or SpO2 readings are recorded yet.")
            return SimpleNamespace(text="Recent readings summary: BP 132/84 mmHg, Heart Rate 78.0 bpm, SpO2 97.0 percent. Glucose, body temperature, and respiratory rate are not recorded.")
        if "[DETECTED_INTENT]: bp" in joined:
            return SimpleNamespace(text="Your latest recorded blood pressure is 132/84 mmHg.")
        if "[DETECTED_INTENT]: heart_rate" in joined:
            return SimpleNamespace(text="Your latest recorded heart rate is 78.0 bpm.")
        if "[DETECTED_INTENT]: spo2" in joined:
            return SimpleNamespace(text="Your latest recorded SpO2 is 97.0 percent.")
        if "[DETECTED_INTENT]: general_education" in joined:
            return SimpleNamespace(text="Blood pressure is the force of circulating blood against arterial walls, measured in mmHg.")
        if "Tamil (ta)" in joined:
            return SimpleNamespace(text="உங்கள் சமீபத்திய இரத்த அழுத்தம் 132/84 mmHg ஆகும்.")
        return SimpleNamespace(text="Contextual response generated.")


class _FakeClient:
    def __init__(self, recorder, mode="ok"):
        self.aio = SimpleNamespace(models=_FakeAsyncModels(recorder, mode=mode))


@pytest.mark.asyncio
async def test_gemini_seven_patient_questions_and_no_pii_leak(client: AsyncClient, monkeypatch):
    patient = await _create_synthetic_patient(with_data=True)
    calls = []

    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-unit-test-key-never-used")
    monkeypatch.setattr(settings, "GEMINI_MODEL", "gemini-3.8-flash")
    monkeypatch.setattr(llm_mod.genai, "Client", lambda api_key: _FakeClient(calls, mode="ok"))

    questions_and_expected = [
        ("What is my medication schedule today?", "SynthMedAlpha"),
        ("Summarize my recent health readings.", "132/84"),
        ("What was my latest blood pressure?", "132/84"),
        ("What is my latest heart rate?", "78.0 bpm"),
        ("What is my latest SpO2?", "97.0 percent"),
        ("What medicines are recorded in my profile?", "SynthMedAlpha"),
        ("Give me a general explanation of blood pressure.", "arterial walls"),
    ]

    conv_id = None
    for q_text, expected_sub in questions_and_expected:
        res = await client.post(
            "/api/v1/ai/chat",
            json={"message": q_text, "language": "en", "conversation_id": conv_id},
            headers=patient["headers"],
        )
        assert res.status_code == 200
        data = res.json()["data"]
        assert expected_sub in data["message"]
        assert data["safety_outcome"] == "passed"
        conv_id = data["conversation_id"]

    assert len(calls) == 7
    assert all(c["model"] == "gemini-3.8-flash" for c in calls)
    # Verify PII (name, email, phone, user_id) is NEVER sent to Gemini
    for c in calls:
        assert patient["name"] not in c["contents"]
        assert patient["email"] not in c["contents"]
        assert patient["phone"] not in c["contents"]
        assert patient["id"] not in c["contents"]


@pytest.mark.asyncio
async def test_gemini_tamil_question_and_missing_data(client: AsyncClient, monkeypatch):
    empty_patient = await _create_synthetic_patient(with_data=False)
    calls = []

    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-unit-test-key")
    monkeypatch.setattr(llm_mod.genai, "Client", lambda api_key: _FakeClient(calls, mode="ok"))

    # Missing medication schedule
    res_med = await client.post(
        "/api/v1/ai/chat",
        json={"message": "What is my medication schedule today?", "language": "en"},
        headers=empty_patient["headers"],
    )
    assert res_med.status_code == 200
    assert "No active medication schedule" in res_med.json()["data"]["message"]

    # Missing health readings summary
    res_sum = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Summarize my recent health readings.", "language": "en"},
        headers=empty_patient["headers"],
    )
    assert res_sum.status_code == 200
    assert "No recent blood pressure" in res_sum.json()["data"]["message"]

    # Tamil query
    res_ta = await client.post(
        "/api/v1/ai/chat",
        json={"message": "எனது இரத்த அழுத்தம் என்ன?", "language": "ta"},
        headers=empty_patient["headers"],
    )
    assert res_ta.status_code == 200
    assert any("\u0B80" <= ch <= "\u0BFF" for ch in res_ta.json()["data"]["message"])


@pytest.mark.asyncio
async def test_gemini_safety_guardrails_bypass_llm(client: AsyncClient, monkeypatch):
    patient = await _create_synthetic_patient(with_data=True)
    calls = []

    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-unit-test-key")
    monkeypatch.setattr(llm_mod.genai, "Client", lambda api_key: _FakeClient(calls, mode="ok"))

    # Emergency bypasses Gemini
    res_em = await client.post(
        "/api/v1/ai/chat",
        json={"message": "I have severe chest pain right now", "language": "en"},
        headers=patient["headers"],
    )
    assert res_em.status_code == 200
    assert res_em.json()["data"]["is_emergency"] is True
    assert res_em.json()["data"]["safety_outcome"] == "emergency_escalation"

    # Stopping/changing medication refusal bypasses Gemini
    res_ref = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Should I stop my medication tomorrow?", "language": "en"},
        headers=patient["headers"],
    )
    assert res_ref.status_code == 200
    assert res_ref.json()["data"]["safety_outcome"] == "refused_clinical_claim"

    # Zero Gemini API calls should have been made
    assert len(calls) == 0


@pytest.mark.asyncio
async def test_gemini_error_and_timeout_safe_fallback(client: AsyncClient, monkeypatch):
    patient = await _create_synthetic_patient(with_data=True)
    calls = []

    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-unit-test-key-secret")
    monkeypatch.setattr(llm_mod.genai, "Client", lambda api_key: _FakeClient(calls, mode="error"))

    res = await client.post(
        "/api/v1/ai/chat",
        json={"message": "What is my medication schedule today?", "language": "en"},
        headers=patient["headers"],
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["safety_outcome"] == "fallback"
    assert "SynthMedAlpha" in data["message"]
    assert "Your recorded vitals are within standard healthy reference ranges" not in data["message"]
    assert "fake-unit-test-key-secret" not in data["message"]


@pytest.mark.asyncio
async def test_conversation_ownership_and_unauthorized_access(client: AsyncClient, monkeypatch):
    p1 = await _create_synthetic_patient(with_data=True)
    p2 = await _create_synthetic_patient(with_data=False)
    calls = []

    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-unit-test-key")
    monkeypatch.setattr(llm_mod.genai, "Client", lambda api_key: _FakeClient(calls, mode="ok"))

    # Unauthenticated request -> 401
    res_401 = await client.post("/api/v1/ai/chat", json={"message": "What is my latest SpO2?"})
    assert res_401.status_code == 401

    # Cross-patient subject_id without FamilyLink -> 403
    res_403 = await client.post(
        "/api/v1/ai/chat",
        json={"message": "What is my latest SpO2?", "subject_id": p1["id"]},
        headers=p2["headers"],
    )
    assert res_403.status_code == 403

    # Start conversation as p1
    res_c1 = await client.post(
        "/api/v1/ai/chat",
        json={"message": "What was my latest blood pressure?"},
        headers=p1["headers"],
    )
    assert res_c1.status_code == 200
    p1_conv_id = res_c1.json()["data"]["conversation_id"]

    # p2 trying to continue p1's conversation_id -> 404
    res_hijack = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Continue chat", "conversation_id": p1_conv_id},
        headers=p2["headers"],
    )
    assert res_hijack.status_code == 404


@pytest.mark.asyncio
async def test_refresh_token_preserves_actual_db_role(client: AsyncClient):
    # Login as Admin (role = admin)
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"contact": "admin@shms.health", "password": "Admin@SHMS2026!"},
    )
    assert login_res.status_code == 200
    refresh_token = login_res.json()["data"]["refresh_token"]

    # Refresh token
    ref_res = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_token},
    )
    assert ref_res.status_code == 200
    new_access = ref_res.json()["data"]["access_token"]
    payload = decode_token(new_access)
    assert payload is not None
    assert payload["role"] == "admin"
