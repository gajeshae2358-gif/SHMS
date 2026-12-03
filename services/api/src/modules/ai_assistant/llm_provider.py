import asyncio
import logging
from typing import Dict, List, Optional, Tuple
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from src.core.config import settings

logger = logging.getLogger("ai_assistant.llm_provider")

SYSTEM_INSTRUCTION = """You are a safe, bilingual (English and Tamil) Personal Health Assistant inside a Smart Health Monitoring System.

Strict Rules:
1. Answer ONLY the user's specific question based on their detected intent. Do not give a generic summary if they asked about a specific medication schedule or single vital sign.
2. Language: If the requested language is Tamil ('ta') or the user writes in Tamil, respond in clear, respectful Tamil. Otherwise respond in clear English.
3. Grounding & Honesty:
   - Use ONLY the verified de-identified clinical records supplied in [PATIENT_CONTEXT].
   - NEVER invent medications, dosages, schedule times, vital readings, dates, or meals.
   - If the context says "No active medications recorded" or "Not recorded" for a requested metric, explicitly tell the user that no record is available.
   - Do NOT automatically claim all vitals are healthy unless the provided values support it; report actual numbers, units, and timestamps factually and note missing readings.
4. Clinical Safety & Wearable Boundaries:
   - NEVER diagnose diseases or medical conditions.
   - NEVER prescribe medications or recommend changing, starting, or stopping any prescribed medication.
   - Do NOT claim smartwatch or consumer wearable readings are medical-grade diagnostic instruments.
   - Keep explanations educational and supportive, advising consultation with a licensed doctor for clinical decisions or concerning readings.
5. Freshness, Gaps & Knowledge Separation:
   - Explicitly tell the user when requested metrics are "Not recorded", "OUTDATED", or lack a prior reading for comparison.
   - Clearly distinguish general wellness/educational guidance ([EDUCATIONAL_KNOWLEDGE_CONTEXT]) from the user's actual personal recorded measurements ([PATIENT_CONTEXT]).
6. Privacy:
   - Never ask for or output personal identifiers (names, emails, phone numbers, IDs, MAC addresses).
"""


class GeminiProvider:
    @staticmethod
    async def generate_response(
        user_message: str,
        intent: str,
        language: str,
        deidentified_context: str,
        history: Optional[List[Dict[str, str]]] = None,
        model_name: Optional[str] = None,
        timeout_seconds: Optional[float] = None,
        knowledge_context: Optional[str] = None,
    ) -> Tuple[Optional[str], str]:
        """
        Calls Google Gemini Flash via google-genai async client.
        Returns (text, status_or_model_name). Returns (None, error_reason) on failure.
        """
        api_key = (settings.GEMINI_API_KEY or "").strip()
        if not api_key:
            logger.warning("Gemini provider selected but GEMINI_API_KEY is not configured.")
            return None, "gemini_unconfigured"

        target_model = model_name or settings.GEMINI_MODEL or "gemini-3.8-flash"
        timeout_s = timeout_seconds or settings.LLM_TIMEOUT_SECONDS or 15.0
        preferred_lang = "Tamil (ta)" if language.startswith("ta") else "English (en)"

        contents: List[types.Content] = []
        for turn in (history or [])[-6:]:
            role = "model" if turn.get("role") == "assistant" else "user"
            text = (turn.get("content") or "").strip()
            if text:
                contents.append(
                    types.Content(
                        role=role,
                        parts=[types.Part.from_text(text=text)],
                    )
                )

        rag_block = (
            f"\n\n[EDUCATIONAL_KNOWLEDGE_CONTEXT (General Wellness Reference Only — Not Personal Telemetry)]\n{knowledge_context}"
            if knowledge_context
            else ""
        )
        prompt = (
            f"[PREFERRED_LANGUAGE]: {preferred_lang}\n"
            f"[DETECTED_INTENT]: {intent}\n\n"
            f"[PATIENT_CONTEXT]\n{deidentified_context}"
            f"{rag_block}\n\n"
            f"[USER_QUESTION]\n{user_message}"
        )
        contents.append(
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=prompt)],
            )
        )

        config = types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            temperature=0.2,
            max_output_tokens=600,
        )

        try:
            client = genai.Client(api_key=api_key)
            response = await asyncio.wait_for(
                client.aio.models.generate_content(
                    model=target_model,
                    contents=contents,
                    config=config,
                ),
                timeout=timeout_s,
            )
            text = (getattr(response, "text", None) or "").strip()
            if not text:
                logger.warning("Gemini returned an empty response body.")
                return None, "empty_response"
            return text, target_model
        except asyncio.TimeoutError:
            logger.warning("Gemini API request timed out after %ss.", timeout_s)
            return None, "timeout"
        except genai_errors.APIError as exc:
            code = getattr(exc, "code", None)
            if code == 429:
                logger.warning("Gemini API rate limit exceeded (429).")
                return None, "rate_limited"
            logger.warning("Gemini API returned error status=%s.", code)
            return None, "api_error"
        except Exception as exc:
            logger.warning("Gemini provider failed with %s.", type(exc).__name__)
            return None, "error"
