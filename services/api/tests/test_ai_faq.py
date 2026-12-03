import json
from pathlib import Path
from types import SimpleNamespace
import pytest
from httpx import AsyncClient

from src.core.config import settings
from src.modules.ai_assistant import llm_provider as llm_mod
from src.modules.ai_assistant.faq_service import FaqService

_DATASET_PATH = (
    Path(__file__).resolve().parents[1]
    / "data"
    / "faq"
    / "SmartHealth_Additional_FAQ_Dataset_20.json"
)
_RAW_DATASET = json.loads(_DATASET_PATH.read_text(encoding="utf-8"))
_ALL_FAQS = _RAW_DATASET["faqs"]


class _RecordingFailIfCalledClient:
    def __init__(self, calls):
        self.calls = calls
        self.aio = SimpleNamespace(models=self)

    async def generate_content(self, model, contents, config):
        self.calls.append(model)
        raise RuntimeError("Gemini should not be called when FAQ matches or when testing unavailable fallback")


class _MockGeminiOkClient:
    def __init__(self, calls):
        self.calls = calls
        self.aio = SimpleNamespace(models=self)

    async def generate_content(self, model, contents, config):
        text_blobs = []
        for c in contents:
            for p in getattr(c, "parts", []):
                text_blobs.append(getattr(p, "text", ""))
        joined = "\n".join(text_blobs)
        self.calls.append({"model": model, "joined": joined})
        if "[DETECTED_INTENT]: medication_schedule" in joined:
            return SimpleNamespace(text="Personalized medication schedule: Amlodipine Besylate 5 mg at 08:00.")
        if "[DETECTED_INTENT]: bp" in joined:
            return SimpleNamespace(text="Personalized latest BP reading from your profile is 124/80 mmHg.")
        return SimpleNamespace(text="Gemini non-FAQ educational guidance.")


def test_faq_loader_loads_all_20_unique_records():
    faqs = FaqService.load_faqs(force_reload=True)
    faq_ids = [f["faq_id"] for f in faqs]
    assert len(faqs) == 20
    assert len(set(faq_ids)) == 20
    assert faq_ids == [f"FAQ{i:03d}" for i in range(21, 41)]


@pytest.mark.asyncio
@pytest.mark.parametrize("faq", _ALL_FAQS, ids=[f["faq_id"] for f in _ALL_FAQS])
async def test_all_20_faqs_english_exact_without_gemini(client: AsyncClient, candidate1_headers, monkeypatch, faq):
    calls = []
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    monkeypatch.setattr(llm_mod.genai, "Client", lambda api_key: _RecordingFailIfCalledClient(calls))

    res = await client.post(
        "/api/v1/ai/chat",
        json={"message": faq["question"]["en"], "language": "en"},
        headers=candidate1_headers,
    )
    assert res.status_code == 200
    data = res.json()["data"]

    assert data["safety_outcome"] == "faq_matched"
    assert data["ai_generated"] is False
    assert data["faq"]["faq_id"] == faq["faq_id"]
    assert faq["answer"]["en"] in data["message"]
    assert faq["safety_note"]["en"] in data["message"]
    assert faq["source"]["title"] in data["message"]
    assert faq["source"]["url"] in data["message"]
    assert len(calls) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("faq", _ALL_FAQS, ids=[f"{f['faq_id']}_ta" for f in _ALL_FAQS])
async def test_all_20_faqs_tamil_exact_without_gemini(client: AsyncClient, candidate1_headers, monkeypatch, faq):
    calls = []
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    monkeypatch.setattr(llm_mod.genai, "Client", lambda api_key: _RecordingFailIfCalledClient(calls))

    res = await client.post(
        "/api/v1/ai/chat",
        json={"message": faq["question"]["ta"], "language": "ta"},
        headers=candidate1_headers,
    )
    assert res.status_code == 200
    data = res.json()["data"]

    assert data["safety_outcome"] == "faq_matched"
    assert data["ai_generated"] is False
    assert data["faq"]["faq_id"] == faq["faq_id"]
    assert faq["answer"]["ta"] in data["message"]
    assert faq["safety_note"]["ta"] in data["message"]
    assert faq["source"]["title"] in data["message"]
    assert faq["source"]["url"] in data["message"]
    assert len(calls) == 0


@pytest.mark.asyncio
async def test_faq037_rephrased_balance_question(client: AsyncClient, candidate1_headers, monkeypatch):
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

    faq037 = next(f for f in _ALL_FAQS if f["faq_id"] == "FAQ037")
    res = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How can older adults improve balance and prevent falls?", "language": "en"},
        headers=candidate1_headers,
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["safety_outcome"] == "faq_matched"
    assert data["faq"]["faq_id"] == "FAQ037"
    assert faq037["answer"]["en"] in data["message"]
    assert faq037["safety_note"]["en"] in data["message"]


@pytest.mark.asyncio
async def test_personal_questions_bypass_faq_and_use_gemini(client: AsyncClient, candidate1_headers, monkeypatch):
    calls = []
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-unit-key")
    monkeypatch.setattr(llm_mod.genai, "Client", lambda api_key: _MockGeminiOkClient(calls))

    res_bp = await client.post(
        "/api/v1/ai/chat",
        json={"message": "What is my latest blood pressure?", "language": "en"},
        headers=candidate1_headers,
    )
    assert res_bp.status_code == 200
    assert res_bp.json()["data"]["safety_outcome"] == "passed"
    assert "124/80" in res_bp.json()["data"]["message"]

    res_med = await client.post(
        "/api/v1/ai/chat",
        json={"message": "What is my medication schedule today?", "language": "en"},
        headers=candidate1_headers,
    )
    assert res_med.status_code == 200
    assert res_med.json()["data"]["safety_outcome"] == "passed"
    assert "Amlodipine" in res_med.json()["data"]["message"]

    # Non-FAQ general question falls through to Gemini
    res_gen = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How do wearable ECG patches sample rhythm signals?", "language": "en"},
        headers=candidate1_headers,
    )
    assert res_gen.status_code == 200
    assert res_gen.json()["data"]["safety_outcome"] == "passed"
    assert "Gemini non-FAQ educational guidance" in res_gen.json()["data"]["message"]
    assert len(calls) == 3


@pytest.mark.asyncio
async def test_safety_and_auth_preserved_with_faq_enabled(client: AsyncClient, candidate1_headers):
    # Unauthenticated -> 401
    res_401 = await client.post(
        "/api/v1/ai/chat",
        json={"message": "How can older adults improve their balance?", "language": "en"},
    )
    assert res_401.status_code == 401

    # Emergency always overrides everything
    res_em = await client.post(
        "/api/v1/ai/chat",
        json={"message": "I have chest pain and trouble breathing", "language": "en"},
        headers=candidate1_headers,
    )
    assert res_em.status_code == 200
    assert res_em.json()["data"]["safety_outcome"] == "emergency_escalation"

    # Diagnosis/dosing refusal remains active
    res_ref = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Should I stop taking my blood pressure medicine?", "language": "en"},
        headers=candidate1_headers,
    )
    assert res_ref.status_code == 200
    assert res_ref.json()["data"]["safety_outcome"] == "refused_clinical_claim"
