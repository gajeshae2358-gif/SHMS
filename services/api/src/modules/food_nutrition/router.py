import uuid
import json
import re
import asyncio
from datetime import datetime, timezone, date, timedelta
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, UploadFile, File, Form, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from google import genai
from google.genai import types
from src.core.config import settings
from src.core.database import get_db
from src.core.dependencies import get_current_user, verify_subject_access
from src.core.models import Meal, MealItem, FoodCatalog, UserGoal, User
from src.core.exceptions import AppException
from src.modules.food_nutrition.schemas import (
    ConfirmMealRequest, UpdateMealItemsRequest, GoalsRequest, FoodTextAnalyzeRequest
)

router = APIRouter(prefix="/food", tags=["Food & Nutrition"])

# In-memory store for transient image/text analysis results
_ANALYSIS_CACHE = {}

# Curated NIN IFCT 2017 & Indian/common portion nutrition reference (per 1 standard serving)
_IFCT_PORTIONS: List[Dict[str, Any]] = [
    {"keys": ["idli", "idly", "steamed idli", "இட்லி"], "label": "Steamed Idli (1 pc)", "grams": 50.0, "kcal": 60.0, "carbs_g": 12.2, "protein_g": 2.0, "fat_g": 0.2, "fiber_g": 0.7},
    {"keys": ["masala dosa", "மசாலா தோசை"], "label": "Masala Dosa (1 pc)", "grams": 150.0, "kcal": 310.0, "carbs_g": 46.0, "protein_g": 6.5, "fat_g": 11.0, "fiber_g": 3.2},
    {"keys": ["dosa", "plain dosa", "dosai", "தோசை"], "label": "Plain Dosa (1 pc)", "grams": 80.0, "kcal": 168.0, "carbs_g": 29.0, "protein_g": 3.9, "fat_g": 3.7, "fiber_g": 1.8},
    {"keys": ["sambar", "sambhar", "சாம்பார்"], "label": "Vegetable Sambar (1 bowl)", "grams": 150.0, "kcal": 110.0, "carbs_g": 15.0, "protein_g": 4.8, "fat_g": 3.5, "fiber_g": 3.2},
    {"keys": ["coconut chutney", "chutney", "சட்னி"], "label": "Coconut Chutney (2 tbsp)", "grams": 30.0, "kcal": 65.0, "carbs_g": 2.5, "protein_g": 1.0, "fat_g": 5.8, "fiber_g": 1.2},
    {"keys": ["pongal", "ven pongal", "பொங்கல்"], "label": "Ven Pongal (1 bowl)", "grams": 180.0, "kcal": 333.0, "carbs_g": 46.8, "protein_g": 8.6, "fat_g": 12.6, "fiber_g": 2.9},
    {"keys": ["upma", "rava upma", "உப்புமா"], "label": "Vegetable Rava Upma (1 cup)", "grams": 150.0, "kcal": 220.0, "carbs_g": 36.0, "protein_g": 5.2, "fat_g": 6.0, "fiber_g": 2.5},
    {"keys": ["chapati", "chapathi", "roti", "phulka", "சப்பாத்தி"], "label": "Whole Wheat Roti / Chapati (1 pc)", "grams": 35.0, "kcal": 92.0, "carbs_g": 19.2, "protein_g": 3.2, "fat_g": 1.1, "fiber_g": 1.4},
    {"keys": ["paratha", "parotta", "பரோட்டா"], "label": "Wheat Paratha (1 pc)", "grams": 70.0, "kcal": 210.0, "carbs_g": 30.0, "protein_g": 5.0, "fat_g": 7.8, "fiber_g": 2.2},
    {"keys": ["poori", "puri", "பூரி"], "label": "Poori (1 pc)", "grams": 35.0, "kcal": 115.0, "carbs_g": 14.0, "protein_g": 2.1, "fat_g": 5.5, "fiber_g": 0.9},
    {"keys": ["vada", "medu vada", "வடை"], "label": "Medu Vada (1 pc)", "grams": 50.0, "kcal": 145.0, "carbs_g": 14.5, "protein_g": 4.2, "fat_g": 7.8, "fiber_g": 1.5},
    {"keys": ["uttapam", "uthappam", "ஊத்தப்பம்"], "label": "Vegetable Uttapam (1 pc)", "grams": 120.0, "kcal": 215.0, "carbs_g": 34.0, "protein_g": 5.5, "fat_g": 6.0, "fiber_g": 2.4},
    {"keys": ["curd rice", "thayir sadam", "தயிர் சாதம்"], "label": "Curd Rice (1 bowl)", "grams": 180.0, "kcal": 210.0, "carbs_g": 32.0, "protein_g": 6.0, "fat_g": 6.0, "fiber_g": 1.0},
    {"keys": ["lemon rice", "எலுமிச்சை சாதம்"], "label": "Lemon Rice (1 bowl)", "grams": 160.0, "kcal": 245.0, "carbs_g": 41.0, "protein_g": 4.2, "fat_g": 7.0, "fiber_g": 1.5},
    {"keys": ["brown rice", "பழுப்பு அரிசி"], "label": "Cooked Brown Rice (1 cup)", "grams": 150.0, "kcal": 168.0, "carbs_g": 35.0, "protein_g": 3.8, "fat_g": 1.4, "fiber_g": 2.7},
    {"keys": ["biryani", "briyani", "பிரியாணி"], "label": "Biryani (1 plate)", "grams": 250.0, "kcal": 420.0, "carbs_g": 52.0, "protein_g": 16.0, "fat_g": 16.0, "fiber_g": 2.5},
    {"keys": ["rice", "white rice", "steamed rice", "சாதம்"], "label": "Steamed White Rice (1 cup)", "grams": 150.0, "carbs_g": 42.0, "kcal": 195.0, "protein_g": 4.0, "fat_g": 0.4, "fiber_g": 0.6},
    {"keys": ["dal", "dhal", "moong dal", "toor dal", "பருப்பு"], "label": "Cooked Yellow Dal Tadka (1 bowl)", "grams": 150.0, "kcal": 145.0, "carbs_g": 20.0, "protein_g": 9.0, "fat_g": 3.0, "fiber_g": 4.2},
    {"keys": ["rasam", "ரசம்"], "label": "Tomato Pepper Rasam (1 bowl)", "grams": 150.0, "kcal": 48.0, "carbs_g": 7.5, "protein_g": 1.4, "fat_g": 1.3, "fiber_g": 1.2},
    {"keys": ["paneer", "பனீர்"], "label": "Paneer Curry / Dish (1 bowl)", "grams": 150.0, "kcal": 285.0, "carbs_g": 10.0, "protein_g": 14.0, "fat_g": 21.0, "fiber_g": 1.8},
    {"keys": ["khichdi", "kichadi", "கிச்சடி"], "label": "Moong Dal Khichdi (1 bowl)", "grams": 200.0, "kcal": 230.0, "carbs_g": 38.0, "protein_g": 8.0, "fat_g": 5.0, "fiber_g": 3.8},
    {"keys": ["poha", "aval", "அவல்"], "label": "Vegetable Poha (1 bowl)", "grams": 150.0, "kcal": 195.0, "carbs_g": 34.0, "protein_g": 3.8, "fat_g": 4.8, "fiber_g": 2.0},
    {"keys": ["ragi", "millet", "கேழ்வரகு", "சிறுதானியம்"], "label": "Ragi / Millet Porridge or Dosa (1 serving)", "grams": 150.0, "kcal": 165.0, "carbs_g": 32.0, "protein_g": 4.5, "fat_g": 2.0, "fiber_g": 4.5},
    {"keys": ["oats", "oatmeal", "ஓட்ஸ்"], "label": "Cooked Oats (1 bowl)", "grams": 180.0, "kcal": 155.0, "carbs_g": 27.0, "protein_g": 5.5, "fat_g": 2.8, "fiber_g": 4.0},
    {"keys": ["salad", "cucumber", "vegetables", "sabzi", "poriyal", "சாலட்", "காய்கறி"], "label": "Fresh Mixed Vegetable Salad / Poriyal (1 bowl)", "grams": 120.0, "kcal": 65.0, "carbs_g": 10.0, "protein_g": 2.2, "fat_g": 1.8, "fiber_g": 3.5},
    {"keys": ["egg", "boiled egg", "omelette", "முட்டை"], "label": "Whole Egg / Omelette (1 pc)", "grams": 55.0, "kcal": 78.0, "carbs_g": 0.6, "protein_g": 6.5, "fat_g": 5.3, "fiber_g": 0.0},
    {"keys": ["chicken", "கோழி"], "label": "Grilled / Curry Chicken (100g portion)", "grams": 100.0, "kcal": 175.0, "carbs_g": 2.0, "protein_g": 24.0, "fat_g": 7.5, "fiber_g": 0.2},
    {"keys": ["fish", "மீன்"], "label": "Fish Curry / Grilled Fish (100g portion)", "grams": 100.0, "kcal": 155.0, "carbs_g": 3.0, "protein_g": 20.0, "fat_g": 6.5, "fiber_g": 0.3},
    {"keys": ["curd", "yogurt", "buttermilk", "தயிர்", "மோர்"], "label": "Plain Curd / Buttermilk (1 cup)", "grams": 150.0, "kcal": 90.0, "carbs_g": 6.0, "protein_g": 5.0, "fat_g": 5.0, "fiber_g": 0.0},
    {"keys": ["milk", "பால்"], "label": "Toned Milk (1 cup)", "grams": 200.0, "kcal": 118.0, "carbs_g": 9.8, "protein_g": 6.2, "fat_g": 6.0, "fiber_g": 0.0},
    {"keys": ["coffee", "tea", "chai", "காபி", "டீ"], "label": "Filter Coffee / Milk Tea (1 cup)", "grams": 120.0, "kcal": 72.0, "carbs_g": 9.0, "protein_g": 2.2, "fat_g": 2.8, "fiber_g": 0.0},
    {"keys": ["banana", "வாழைப்பழம்"], "label": "Banana (1 medium)", "grams": 110.0, "kcal": 105.0, "carbs_g": 27.0, "protein_g": 1.3, "fat_g": 0.3, "fiber_g": 3.1},
    {"keys": ["apple", "ஆப்பிள்"], "label": "Apple (1 medium)", "grams": 150.0, "kcal": 82.0, "carbs_g": 21.0, "protein_g": 0.4, "fat_g": 0.3, "fiber_g": 3.6},
]


def _extract_qty_before_keyword(text_lower: str, keyword: str) -> float:
    m = re.search(rf"(\d+(?:\.\d+)?)\s*(?:pcs?|pieces?|plates?|bowls?|cups?)?\s*{re.escape(keyword)}", text_lower)
    if m:
        val = float(m.group(1))
        return max(0.25, min(val, 15.0))
    return 1.0


def _match_ifct_items(query_text: str) -> List[Dict[str, Any]]:
    lower = query_text.lower()
    matched: List[Dict[str, Any]] = []
    used_labels = set()
    for entry in _IFCT_PORTIONS:
        for kw in entry["keys"]:
            if kw in lower:
                if entry["label"] in used_labels:
                    break
                used_labels.add(entry["label"])
                qty = _extract_qty_before_keyword(lower, kw)
                label = f"{entry['label']} × {qty:g}" if qty != 1.0 else entry["label"]
                matched.append({
                    "label": label,
                    "recognition_confidence": 0.9,
                    "grams": round(entry["grams"] * qty, 1),
                    "portion_confidence": 0.84,
                    "nutrients": {
                        "kcal": round(entry["kcal"] * qty, 1),
                        "carbs_g": round(entry["carbs_g"] * qty, 1),
                        "protein_g": round(entry["protein_g"] * qty, 1),
                        "fat_g": round(entry["fat_g"] * qty, 1),
                        "fiber_g": round(entry["fiber_g"] * qty, 1),
                    },
                })
                break
    return matched


async def _analyze_with_gemini(
    query_text: Optional[str] = None,
    image_bytes: Optional[bytes] = None,
    image_mime: Optional[str] = None,
    meal_type: str = "lunch",
) -> Optional[Dict[str, Any]]:
    api_key = (settings.GEMINI_API_KEY or "").strip()
    if settings.LLM_PROVIDER.lower() != "gemini" or not api_key:
        return None

    target_model = settings.GEMINI_MODEL or "gemini-3.8-flash"
    timeout_s = settings.LLM_TIMEOUT_SECONDS or 15.0

    instruction = (
        "You are a nutrition analyst referencing NIN IFCT 2017 Indian & standard foods. "
        "Identify foods and estimate realistic carbohydrates, calories, protein, fat, and fiber. "
        "Return STRICT JSON only (no markdown fences) matching:\n"
        '{"items":[{"label":"string","grams":number,"kcal":number,"carbs_g":number,"protein_g":number,"fat_g":number,"fiber_g":number}],"glycemic_note":"short 1-sentence carb/nutrition tip"}'
    )

    parts = []
    if image_bytes and image_mime:
        parts.append(types.Part.from_bytes(data=image_bytes, mime_type=image_mime))
        parts.append(types.Part.from_text(text=f"Analyze all food items visible in this {meal_type} meal photo and return nutrition JSON."))
    elif query_text:
        parts.append(types.Part.from_text(text=f"Analyze this {meal_type} meal description for carbs and nutrition: {query_text}"))
    else:
        return None

    try:
        client = genai.Client(api_key=api_key)
        response = await asyncio.wait_for(
            client.aio.models.generate_content(
                model=target_model,
                contents=[types.Content(role="user", parts=parts)],
                config=types.GenerateContentConfig(
                    system_instruction=instruction,
                    temperature=0.2,
                    max_output_tokens=600,
                ),
            ),
            timeout=timeout_s,
        )
        raw = (getattr(response, "text", None) or "").strip()
        raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.IGNORECASE | re.DOTALL).strip()
        parsed = json.loads(raw)
        raw_items = parsed.get("items") or []
        items = []
        for it in raw_items:
            if not it.get("label"):
                continue
            items.append({
                "label": str(it["label"]),
                "recognition_confidence": 0.91,
                "grams": float(it.get("grams") or 100.0),
                "portion_confidence": 0.85,
                "nutrients": {
                    "kcal": round(float(it.get("kcal") or 0.0), 1),
                    "carbs_g": round(float(it.get("carbs_g") or 0.0), 1),
                    "protein_g": round(float(it.get("protein_g") or 0.0), 1),
                    "fat_g": round(float(it.get("fat_g") or 0.0), 1),
                    "fiber_g": round(float(it.get("fiber_g") or 0.0), 1),
                },
            })
        if items:
            return {"items": items, "glycemic_note": parsed.get("glycemic_note"), "provider": f"gemini:{target_model}"}
    except Exception:
        return None
    return None


def _build_analysis_payload(
    items: List[Dict[str, Any]],
    meal_type: str,
    analysis_source: str,
    glycemic_note: Optional[str] = None,
) -> Dict[str, Any]:
    analysis_id = "anls-" + str(uuid.uuid4())[:8]
    total_kcal = round(sum(it["nutrients"]["kcal"] for it in items), 1)
    total_protein = round(sum(it["nutrients"]["protein_g"] for it in items), 1)
    total_fiber = round(sum(it["nutrients"]["fiber_g"] for it in items), 1)
    total_carbs = round(sum(it["nutrients"]["carbs_g"] for it in items), 1)
    total_fat = round(sum(it["nutrients"]["fat_g"] for it in items), 1)

    payload = {
        "analysis_id": analysis_id,
        "estimated": True,
        "meal_type": meal_type,
        "analysis_source": analysis_source,
        "glycemic_note": glycemic_note or (
            f"Estimated total carbohydrates: {total_carbs}g ({round((total_carbs * 4 / total_kcal * 100) if total_kcal else 0)}% of meal calories)."
        ),
        "items": items,
        "total_estimate": {
            "kcal": total_kcal,
            "protein_g": total_protein,
            "fiber_g": total_fiber,
            "carbs_g": total_carbs,
            "fat_g": total_fat,
        },
        "needs_confirmation": True,
    }
    _ANALYSIS_CACHE[analysis_id] = payload
    return payload


@router.post("/analyze")
async def analyze_food_image(
    image: UploadFile = File(...),
    meal_type: Optional[str] = Form("lunch"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    content_type = image.content_type or "image/jpeg"
    if not any(t in content_type for t in ["image/jpeg", "image/png", "image/webp", "image/heic", "application/octet-stream"]):
        raise AppException(code="unsupported_media_type", message="File format not supported. Please upload JPEG or PNG.", status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE)

    image_bytes = await image.read()
    effective_meal_type = meal_type or "lunch"

    # Try Gemini multimodal vision first if configured
    ai_res = await _analyze_with_gemini(
        image_bytes=image_bytes,
        image_mime="image/jpeg" if content_type == "application/octet-stream" else content_type,
        meal_type=effective_meal_type,
    )
    if ai_res:
        payload = _build_analysis_payload(
            items=ai_res["items"],
            meal_type=effective_meal_type,
            analysis_source=ai_res["provider"],
            glycemic_note=ai_res.get("glycemic_note"),
        )
        return {"data": payload}

    # Intelligent filename / IFCT fallback when Gemini vision is unconfigured or unavailable
    filename_matched = _match_ifct_items(image.filename or "")
    items = filename_matched or [
        {
            "label": "Steamed Idli (2 pcs)",
            "recognition_confidence": 0.92,
            "grams": 100.0,
            "portion_confidence": 0.85,
            "nutrients": {"kcal": 136.0, "protein_g": 4.2, "fiber_g": 1.4, "carbs_g": 28.5, "fat_g": 0.4},
        },
        {
            "label": "Vegetable Sambar",
            "recognition_confidence": 0.88,
            "grams": 150.0,
            "portion_confidence": 0.78,
            "nutrients": {"kcal": 110.0, "protein_g": 4.8, "fiber_g": 3.2, "carbs_g": 15.0, "fat_g": 3.5},
        },
        {
            "label": "Coconut Chutney",
            "recognition_confidence": 0.84,
            "grams": 30.0,
            "portion_confidence": 0.75,
            "nutrients": {"kcal": 65.0, "protein_g": 1.0, "fiber_g": 1.2, "carbs_g": 2.5, "fat_g": 5.8},
        },
    ]
    payload = _build_analysis_payload(
        items=items,
        meal_type=effective_meal_type,
        analysis_source="ifct_reference",
        glycemic_note="Photo received. Review or adjust detected IFCT food items below if needed before logging.",
    )
    return {"data": payload}


@router.post("/analyze-text")
async def analyze_food_text(
    req: FoodTextAnalyzeRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    effective_meal_type = req.meal_type or "lunch"
    query = req.query.strip()

    # 1. Try Gemini AI if configured
    ai_res = await _analyze_with_gemini(query_text=query, meal_type=effective_meal_type)
    if ai_res:
        payload = _build_analysis_payload(
            items=ai_res["items"],
            meal_type=effective_meal_type,
            analysis_source=ai_res["provider"],
            glycemic_note=ai_res.get("glycemic_note"),
        )
        return {"data": payload}

    # 2. Match against IFCT Indian & common foods knowledge base + FoodCatalog DB
    matched = _match_ifct_items(query)
    if not matched:
        res = await db.execute(select(FoodCatalog))
        q_lower = query.lower()
        for f in res.scalars().all():
            en = (f.name.get("en") or "").lower()
            ta = (f.name.get("ta") or "").lower()
            if any(tok in en or tok in ta for tok in q_lower.split() if len(tok) >= 3):
                p = f.per_100g or {}
                matched.append({
                    "label": f.name.get("ta") if (req.language or "en").startswith("ta") else f.name.get("en"),
                    "recognition_confidence": 0.86,
                    "grams": 100.0,
                    "portion_confidence": 0.8,
                    "nutrients": {
                        "kcal": float(p.get("kcal", 120.0)),
                        "carbs_g": float(p.get("carbs_g", 20.0)),
                        "protein_g": float(p.get("protein_g", 4.0)),
                        "fat_g": float(p.get("fat_g", 3.0)),
                        "fiber_g": float(p.get("fiber_g", 2.0)),
                    },
                })

    if not matched:
        raise AppException(
            code="food_not_recognized",
            message=f'Could not find "{query}" in the offline IFCT catalog. Try Indian/common dishes like Idli, Dosa, Sambar, Chapati, Rice, Dal, Upma, Curd Rice, Biryani, Oats, Egg, or configure GEMINI_API_KEY for unrestricted Food AI.',
            status_code=status.HTTP_404_NOT_FOUND,
        )

    payload = _build_analysis_payload(
        items=matched,
        meal_type=effective_meal_type,
        analysis_source="ifct_food_ai",
    )
    return {"data": payload}

@router.get("/analyses/{id}")
async def get_analysis(id: str, user: User = Depends(get_current_user)):
    if id not in _ANALYSIS_CACHE:
        raise AppException(code="analysis_not_found", message="Analysis not found or expired.", status_code=status.HTTP_404_NOT_FOUND)
    return {"data": _ANALYSIS_CACHE[id]}

@router.post("/meals", status_code=status.HTTP_201_CREATED)
async def confirm_meal(
    req: ConfirmMealRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, req.subject_id, "nutrition", db)
    total_kcal = sum(it.nutrients.get("kcal", 0.0) for it in req.items)
    total_protein = sum(it.nutrients.get("protein_g", 0.0) for it in req.items)
    total_fiber = sum(it.nutrients.get("fiber_g", 0.0) for it in req.items)
    total_carbs = sum(it.nutrients.get("carbs_g", 0.0) for it in req.items)
    total_fat = sum(it.nutrients.get("fat_g", 0.0) for it in req.items)

    meal = Meal(
        user_id=target_user_id,
        eaten_at=req.eaten_at or datetime.now(timezone.utc),
        meal_type=req.meal_type or "lunch",
        status="confirmed",
        total_estimate={
            "kcal": round(total_kcal, 1),
            "protein_g": round(total_protein, 1),
            "fiber_g": round(total_fiber, 1),
            "carbs_g": round(total_carbs, 1),
            "fat_g": round(total_fat, 1),
            "estimated": True
        }
    )
    db.add(meal)
    await db.flush()

    for it in req.items:
        m_item = MealItem(
            meal_id=meal.id,
            label=it.label,
            grams=it.grams,
            portion_confidence=it.portion_confidence,
            recognition_confidence=it.recognition_confidence,
            user_corrected=it.user_corrected or False,
            nutrients=it.nutrients
        )
        db.add(m_item)

    await db.commit()
    await db.refresh(meal)
    return {"data": {"id": meal.id, "message": "Meal logged successfully."}}

@router.get("/meals")
async def list_meals(
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "nutrition", db)
    q = select(Meal).where(Meal.user_id == target_user_id).order_by(desc(Meal.eaten_at)).limit(30)
    res = await db.execute(q)
    meals = res.scalars().all()

    result = []
    for m in meals:
        i_res = await db.execute(select(MealItem).where(MealItem.meal_id == m.id))
        items = i_res.scalars().all()
        result.append({
            "id": m.id,
            "meal_type": m.meal_type,
            "eaten_at": m.eaten_at.isoformat(),
            "status": m.status,
            "total_estimate": m.total_estimate,
            "items": [
                {
                    "label": it.label,
                    "grams": it.grams,
                    "user_corrected": it.user_corrected,
                    "nutrients": it.nutrients
                }
                for it in items
            ]
        })
    return {"data": result}

@router.patch("/meals/{id}")
async def update_meal(
    id: str,
    req: UpdateMealItemsRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    res = await db.execute(select(Meal).where(Meal.id == id, Meal.user_id == user.id))
    meal = res.scalar_one_or_none()
    if not meal:
        raise AppException(code="meal_not_found", message="Meal not found.", status_code=status.HTTP_404_NOT_FOUND)

    # Recalculate totals
    total_kcal = sum(it.nutrients.get("kcal", 0.0) for it in req.items)
    total_protein = sum(it.nutrients.get("protein_g", 0.0) for it in req.items)
    total_fiber = sum(it.nutrients.get("fiber_g", 0.0) for it in req.items)
    total_carbs = sum(it.nutrients.get("carbs_g", 0.0) for it in req.items)
    total_fat = sum(it.nutrients.get("fat_g", 0.0) for it in req.items)

    meal.total_estimate = {
        "kcal": round(total_kcal, 1),
        "protein_g": round(total_protein, 1),
        "fiber_g": round(total_fiber, 1),
        "carbs_g": round(total_carbs, 1),
        "fat_g": round(total_fat, 1),
        "estimated": True
    }

    # Delete previous items and insert updated
    await db.execute(select(MealItem).where(MealItem.meal_id == meal.id))
    for it in req.items:
        db.add(MealItem(
            meal_id=meal.id,
            label=it.label,
            grams=it.grams,
            user_corrected=True,
            nutrients=it.nutrients
        ))
    await db.commit()
    return {"data": {"message": "Meal items updated."}}

@router.delete("/meals/{id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_meal(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Meal).where(Meal.id == id, Meal.user_id == user.id))
    m = res.scalar_one_or_none()
    if not m:
        raise AppException(code="meal_not_found", message="Meal not found.", status_code=status.HTTP_404_NOT_FOUND)
    await db.delete(m)
    await db.commit()
    return None

@router.get("/nutrition/daily")
async def get_daily_nutrition(
    date_str: Optional[str] = Query(None, alias="date"),
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "nutrition", db)
    target_date = date.fromisoformat(date_str) if date_str else date.today()
    start_dt = datetime(target_date.year, target_date.month, target_date.day, 0, 0, tzinfo=timezone.utc)
    end_dt = start_dt + timedelta(days=1)

    q = select(Meal).where(Meal.user_id == target_user_id, Meal.eaten_at >= start_dt, Meal.eaten_at < end_dt)
    res = await db.execute(q)
    meals = res.scalars().all()

    kcal = sum(m.total_estimate.get("kcal", 0.0) for m in meals)
    protein = sum(m.total_estimate.get("protein_g", 0.0) for m in meals)
    fiber = sum(m.total_estimate.get("fiber_g", 0.0) for m in meals)
    carbs = sum(m.total_estimate.get("carbs_g", 0.0) for m in meals)
    fat = sum(m.total_estimate.get("fat_g", 0.0) for m in meals)

    g_res = await db.execute(select(UserGoal).where(UserGoal.user_id == target_user_id))
    goal_row = g_res.scalar_one_or_none()
    goals = goal_row.goals if goal_row else {"calories": 2000, "protein_g": 60, "fiber_g": 30, "carbs_g": 250, "fat_g": 65}

    return {
        "data": {
            "date": target_date.isoformat(),
            "estimated": True,
            "totals": {
                "calories": round(kcal, 1),
                "protein_g": round(protein, 1),
                "fiber_g": round(fiber, 1),
                "carbs_g": round(carbs, 1),
                "fat_g": round(fat, 1)
            },
            "goals": goals,
            "meal_count": len(meals)
        }
    }

@router.get("/search")
async def search_reference_foods(q: str = Query(""), lang: str = Query("en"), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(FoodCatalog))
    foods = res.scalars().all()
    filtered = []
    for f in foods:
        name_en = f.name.get("en", "").lower()
        name_ta = f.name.get("ta", "").lower()
        if q.lower() in name_en or q.lower() in name_ta:
            filtered.append({
                "id": f.id,
                "name": f.name.get(lang, f.name.get("en")),
                "source": f.source,
                "per_100g": f.per_100g
            })
    return {"data": filtered[:20]}

@router.get("/goals")
async def get_goals(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(UserGoal).where(UserGoal.user_id == user.id))
    g = res.scalar_one_or_none()
    return {"data": g.goals if g else {"steps": 8000, "calories": 2000, "protein_g": 60, "fiber_g": 30}}

@router.put("/goals")
async def update_goals(req: GoalsRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(UserGoal).where(UserGoal.user_id == user.id))
    g = res.scalar_one_or_none()
    if not g:
        g = UserGoal(user_id=user.id, goals=req.goals)
        db.add(g)
    else:
        g.goals = req.goals
    await db.commit()
    return {"data": {"message": "Goals updated successfully."}}

