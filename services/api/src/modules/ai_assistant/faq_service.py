import difflib
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

_FAQ_DIR = Path(__file__).resolve().parents[3] / "data" / "faq"

_STOPWORDS_EN = {
    "a", "an", "and", "are", "as", "at", "be", "between", "by", "can", "do",
    "does", "for", "from", "how", "i", "if", "in", "is", "it", "my", "of",
    "on", "or", "should", "the", "their", "to", "what", "when", "which",
    "why", "with", "your",
}

_STOPWORDS_TA = {
    "என்ன", "எப்படி", "ஏன்", "எப்போது", "எவை", "எவ்வாறு", "மற்றும்", "அல்லது",
    "எனது", "என்", "உள்ள", "பற்றி", "உங்கள்", "ஒரு", "இது", "அது",
}

# Explicit personal-telemetry / medication-record phrases that must stay on the personalized AI flow
_PERSONAL_RECORD_PHRASES = [
    "medication schedule",
    "schedule today",
    "doses today",
    "when to take",
    "my medications",
    "my medication",
    "my medicines",
    "my medicine",
    "my prescription",
    "my latest",
    "my recent",
    "my reading",
    "my readings",
    "my previous",
    "my vitals",
    "summarize my",
    "summary of my",
    "my health summary",
    "my health data",
    "my blood pressure",
    "my heart rate",
    "my pulse",
    "my glucose",
    "my blood sugar",
    "my temperature",
    "my oxygen",
    "my spo2",
    "my steps",
    "steps did i walk",
    "how many steps",
    "did i walk",
    "my sleep",
    "sleep last night",
    "my respiratory",
    "my breathing rate",
    "my watch",
    "my smartwatch",
    "my wearable",
    "my device",
    "compare my",
    "analyse my",
    "analyze my",
    "based on my",
    "my meal",
    "மருந்து அட்டவணை",
    "இன்றைய மருந்து",
    "எனது மருந்து",
    "எனது இரத்த அழுத்தம்",
    "எனது இதய துடிப்பு",
    "எனது அளவீடு",
    "எனது அளவீடுகள்",
    "எனது உடல்நல சுருக்கம்",
    "உடல்நல சுருக்கம்",
    "எனது நடை",
    "நடந்தேன்",
    "எத்தனை அடி",
    "எனது தூக்கம்",
    "நேற்று இரவு",
    "எனது சுவாச",
    "எனது கடிகாரம்",
    "ஒப்பிடு",
]


def _contains_tamil(text: str) -> bool:
    return any("\u0B80" <= ch <= "\u0BFF" for ch in text)


def _normalize_text(text: str) -> str:
    lower = text.strip().lower()
    # Keep Unicode word characters (including Tamil script \u0B80-\u0BFF) and whitespace
    cleaned = re.sub(r"[^\w\s\u0B80-\u0BFF]", " ", lower, flags=re.UNICODE)
    return re.sub(r"\s+", " ", cleaned).strip()


def _tokenize(text: str, is_tamil: bool) -> List[str]:
    norm = _normalize_text(text)
    if not norm:
        return []
    stops = _STOPWORDS_TA if is_tamil else _STOPWORDS_EN
    tokens = [tok for tok in norm.split(" ") if tok and tok not in stops]
    return tokens or norm.split(" ")


class FaqService:
    _cached_faqs: Optional[List[Dict[str, Any]]] = None

    @classmethod
    def load_faqs(cls, force_reload: bool = False) -> List[Dict[str, Any]]:
        if cls._cached_faqs is not None and not force_reload:
            return cls._cached_faqs

        faqs: List[Dict[str, Any]] = []
        seen_ids = set()

        if _FAQ_DIR.exists() and _FAQ_DIR.is_dir():
            for json_path in sorted(_FAQ_DIR.glob("*.json")):
                with json_path.open("r", encoding="utf-8") as fh:
                    data = json.load(fh)
                for record in data.get("faqs", []):
                    faq_id = record.get("faq_id")
                    if not faq_id or faq_id in seen_ids:
                        continue
                    seen_ids.add(faq_id)
                    faqs.append(record)

        cls._cached_faqs = faqs
        return faqs

    @staticmethod
    def is_personal_health_query(message: str) -> bool:
        lower = message.lower().strip()
        return any(phrase in lower for phrase in _PERSONAL_RECORD_PHRASES)

    @classmethod
    def _score_candidate(cls, query_norm: str, query_tokens: List[str], target_text: str, is_tamil: bool) -> float:
        target_norm = _normalize_text(target_text)
        if not query_norm or not target_norm:
            return 0.0
        if query_norm == target_norm:
            return 1.0

        seq_ratio = difflib.SequenceMatcher(None, query_norm, target_norm).ratio()

        target_tokens = _tokenize(target_text, is_tamil=is_tamil)
        q_set = set(query_tokens)
        t_set = set(target_tokens)
        overlap_ratio = len(q_set & t_set) / max(1, len(q_set | t_set))
        recall_ratio = len(q_set & t_set) / max(1, len(t_set))

        substring_boost = 0.0
        if len(query_norm) >= 12 and (query_norm in target_norm or target_norm in query_norm):
            substring_boost = 0.25

        score = max(
            seq_ratio,
            (0.50 * recall_ratio) + (0.30 * overlap_ratio) + (0.20 * seq_ratio) + substring_boost,
        )
        return min(1.0, score)

    @classmethod
    def match_question(
        cls,
        message: str,
        preferred_language: str = "en",
        threshold: float = 0.60,
    ) -> Optional[Tuple[Dict[str, Any], str, float]]:
        """
        Matches a user question against the verified FAQ dataset in English and Tamil.
        Returns (faq_record, response_lang, confidence_score) or None if no reliable match exists.
        """
        query_norm = _normalize_text(message)
        if not query_norm or len(query_norm) < 4:
            return None

        faqs = cls.load_faqs()
        if not faqs:
            return None

        query_has_tamil = _contains_tamil(message)
        search_lang = "ta" if query_has_tamil else "en"
        personal_query = cls.is_personal_health_query(message)

        best_record: Optional[Dict[str, Any]] = None
        best_score = 0.0

        q_tokens = _tokenize(message, is_tamil=query_has_tamil)

        for rec in faqs:
            q_obj = rec.get("question") or {}
            target_q = q_obj.get(search_lang) or ""
            if not target_q:
                continue

            score = cls._score_candidate(query_norm, q_tokens, target_q, is_tamil=query_has_tamil)
            if score > best_score:
                best_score = score
                best_record = rec

        if not best_record:
            return None

        # Never hijack explicit personal telemetry/medication questions unless the text is a near-exact FAQ match
        if personal_query and best_score < 0.90:
            return None

        if best_score < threshold:
            return None

        return best_record, search_lang, round(best_score, 4)

    @classmethod
    def retrieve_related_knowledge(
        cls,
        message: str,
        preferred_language: str = "en",
        top_k: int = 2,
        min_score: float = 0.25,
    ) -> Tuple[str, List[Dict[str, Any]]]:
        """
        Retrieves brief verified educational snippets from the FAQ knowledge base to supplement
        personalized AI responses cleanly as separate reference context (never altering personal readings).
        """
        query_norm = _normalize_text(message)
        if not query_norm:
            return "", []

        faqs = cls.load_faqs()
        if not faqs:
            return "", []

        use_tamil = preferred_language.startswith("ta") or _contains_tamil(message)
        lang_key = "ta" if use_tamil else "en"
        q_tokens = _tokenize(message, is_tamil=use_tamil)

        scored: List[Tuple[float, Dict[str, Any]]] = []
        for rec in faqs:
            q_text = (rec.get("question") or {}).get(lang_key) or ""
            cat_text = rec.get("category") or ""
            combined_target = f"{q_text} {cat_text}".strip()
            score = cls._score_candidate(query_norm, q_tokens, combined_target, is_tamil=use_tamil)
            if score >= min_score:
                scored.append((score, rec))

        scored.sort(key=lambda item: item[0], reverse=True)
        selected = scored[:top_k]
        if not selected:
            return "", []

        lines: List[str] = []
        refs: List[Dict[str, Any]] = []
        for score, rec in selected:
            ans = (rec.get("answer") or {}).get(lang_key) or (rec.get("answer") or {}).get("en", "")
            safety = (rec.get("safety_note") or {}).get(lang_key) or (rec.get("safety_note") or {}).get("en", "")
            src = rec.get("source") or {}
            lines.append(
                f"- [{rec.get('faq_id')}] ({rec.get('category')}): {ans} | Safety Note: {safety}"
            )
            refs.append(
                {
                    "type": "rag_knowledge",
                    "faq_id": rec.get("faq_id"),
                    "category": rec.get("category"),
                    "source_title": src.get("title"),
                    "relevance": round(score, 4),
                }
            )

        return "\n".join(lines), refs

    @staticmethod
    def format_faq_response(record: Dict[str, Any], lang: str) -> str:
        use_lang = "ta" if lang.startswith("ta") else "en"
        answer = (record.get("answer") or {}).get(use_lang) or (record.get("answer") or {}).get("en", "")
        safety_note = (record.get("safety_note") or {}).get(use_lang) or (record.get("safety_note") or {}).get("en", "")
        category = record.get("category", "")
        source = record.get("source") or {}
        source_title = source.get("title", "")
        source_url = source.get("url", "")
        faq_id = record.get("faq_id", "")

        if use_lang == "ta":
            return (
                f"{answer}\n\n"
                f"வகை: {category} ({faq_id})\n"
                f"பாதுகாப்பு குறிப்பு: {safety_note}\n"
                f"ஆதாரம்: {source_title} ({source_url})"
            )

        return (
            f"{answer}\n\n"
            f"Category: {category} ({faq_id})\n"
            f"Safety Note: {safety_note}\n"
            f"Source: {source_title} ({source_url})"
        )
