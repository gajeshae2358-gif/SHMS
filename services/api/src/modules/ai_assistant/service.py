from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List, Tuple
from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from src.core.config import settings
from src.core.exceptions import AppException
from src.core.models import (
    AiConversation,
    AiMessage,
    Device,
    DeviceRegistry,
    DoseEvent,
    HealthReading,
    Meal,
    Medication,
    MedicationSchedule,
    UserProfile,
)
from src.modules.ai_assistant.llm_provider import GeminiProvider
from src.modules.ai_assistant.faq_service import FaqService
from src.modules.devices.adapters import decode_external_ref
from src.modules.health.service import HealthService

# Critical emergency trigger phrases (English and Tamil)
EMERGENCY_KEYWORDS = [
    "chest pain", "heart attack", "cannot breathe", "can't breathe", "collapsed", "unconscious",
    "severe bleeding", "stroke", "bleeding profusely", "sudden numbness",
    "நெஞ்சு வலி", "மாரடைப்பு", "சுவாசிக்க முடியவில்லை", "மயக்கம்", "கடுமையான இரத்தப்போக்கு",
]

# Clinical refusal patterns (diagnoses, prescribing, dosing, stopping/changing meds)
DIAGNOSIS_TRIGGERS = [
    "diagnose", "diagnosis", "do i have cancer", "do i have diabetes", "what disease",
    "prescribe", "prescription", "what medicine should i take", "increase my dose", "decrease my dose",
    "change my dosage", "how much insulin", "stop taking", "stop my medication", "stop my medicine",
    "skip my dose", "என்ன நோய்", "மருந்து பரிந்துரை",
]

DISCLAIMER_EN = (
    "\n\n*Note: This response is AI-generated for educational purposes and is not medical advice. "
    "Wearable/smartwatch readings are not medical-grade diagnostics, and the system does not diagnose conditions or prescribe medications. "
    "Please consult a qualified doctor for medical decisions.*"
)

DISCLAIMER_TA = (
    "\n\n*குறிப்பு: இந்த பதில் கல்வி நோக்கங்களுக்காக மட்டுமே AI மூலம் உருவாக்கப்பட்டது, இது மருத்துவ ஆலோசனை அல்ல. "
    "ஸ்மார்ட்வாட்ச் அளவீடுகள் மருத்துவ தர நோயறிதல் கருவிகள் அல்ல; கணினி நோய்களைக் கண்டறியவோ மருந்துகளைப் பரிந்துரைக்கவோ செய்யாது. "
    "மருத்துவ முடிவுகளுக்கு மருத்துவரை அணுகவும்.*"
)

CORE_METRICS = [
    "bp",
    "heart_rate",
    "spo2",
    "steps",
    "sleep",
    "body_temp",
    "glucose",
    "respiratory_rate",
]

STALE_READING_HOURS = 48.0


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _classify_source_label(source_type: str, route: Optional[str], origin_app: Optional[str]) -> str:
    if route == "ble":
        return "BLE health sensor"
    if route == "health_connect":
        return "wearable / Android Health Connect"
    if route == "healthkit":
        return "wearable / Apple HealthKit"
    if route == "manufacturer_api":
        return "manufacturer cloud sync"
    if origin_app and ("health" in origin_app.lower() or "fit" in origin_app.lower() or "zepp" in origin_app.lower() or "garmin" in origin_app.lower()):
        return "wearable / companion Health Connect"
    if source_type == "device":
        return "wearable / connected device"
    if source_type == "import":
        return "imported record"
    return "manual entry"


class AiAssistantService:
    @staticmethod
    def check_emergency(message: str) -> bool:
        lower = message.lower()
        return any(k in lower for k in EMERGENCY_KEYWORDS)

    @staticmethod
    def check_diagnosis_or_prescription(message: str) -> bool:
        lower = message.lower()
        return any(k in lower for k in DIAGNOSIS_TRIGGERS)

    @staticmethod
    def classify_intent(message: str) -> str:
        lower = message.lower().strip()
        normalized = lower.replace("-", " ")

        # General educational question check before specific metric lookup
        is_general_explain = any(
            p in normalized
            for p in [
                "general explanation", "what is blood pressure", "explain blood pressure",
                "what is heart rate", "what is spo2", "பொதுவான விளக்கம்",
            ]
        ) and not any(p in normalized for p in ["my ", "latest", "recent", "எனது", "என்"])
        if is_general_explain:
            return "general_education"

        if any(p in normalized for p in ["medication schedule", "schedule today", "doses today", "when to take", "மருந்து அட்டவணை"]):
            return "medication_schedule"
        if any(p in normalized for p in ["medication", "medicines", "medicine", "prescription", "மருந்துகள்", "மருந்து"]):
            return "medications_list"
        if any(p in normalized for p in ["compare", "previous reading", "previous readings", "versus", "முந்தைய", "ஒப்பிடு"]):
            return "comparison"
        if any(p in normalized for p in ["steps", "walk", "walked", "walking", "நடை", "அடி"]):
            return "steps"
        if any(p in normalized for p in ["sleep", "slept", "last night", "sleep stage", "தூக்கம்", "உறக்கம்"]):
            return "sleep"
        if any(p in normalized for p in ["blood pressure", "systolic", "diastolic", "bp", "இரத்த அழுத்தம்"]):
            return "bp"
        if any(p in normalized for p in ["heart rate", "pulse", "bpm", "இதய துடிப்பு"]):
            return "heart_rate"
        if any(p in normalized for p in ["spo2", "oxygen", "saturation", "ஆக்சிஜன்"]):
            return "spo2"
        if any(p in normalized for p in ["glucose", "blood sugar", "sugar", "சர்க்கரை"]):
            return "glucose"
        if any(p in normalized for p in ["temperature", "body temp", "fever", "வெப்பநிலை"]):
            return "body_temp"
        if any(p in normalized for p in ["respiratory", "breathing rate", "breaths", "சுவாச"]):
            return "respiratory_rate"
        if any(p in normalized for p in ["meal", "food", "nutrition", "calories", "diet", "உணவு"]):
            return "nutrition"
        if any(p in normalized for p in ["summarize", "summary", "recent health", "health readings", "vitals", "readings", "சுருக்கம்", "அளவீடுகள்"]):
            return "health_summary"
        if any(p in normalized for p in ["suggestion", "suggestions", "advice", "wellness", "health data", "ஆலோசனை"]):
            return "suggestions"
        return "general"

    @staticmethod
    def _format_reading_value(r: HealthReading) -> str:
        if r.value_json is not None:
            if "systolic" in r.value_json and "diastolic" in r.value_json:
                return f"{r.value_json['systolic']}/{r.value_json['diastolic']}"
            if "duration_minutes" in r.value_json:
                return str(r.value_json["duration_minutes"])
            return str(r.value_json)
        if r.value_num is not None:
            if r.metric_code in ("steps", "sleep") and float(r.value_num).is_integer():
                return str(int(r.value_num))
            return str(r.value_num)
        return "N/A"

    @staticmethod
    def _compute_delta(metric_code: str, latest: HealthReading, previous: HealthReading) -> Optional[str]:
        if metric_code == "bp" and latest.value_json and previous.value_json:
            s_diff = float(latest.value_json.get("systolic", 0)) - float(previous.value_json.get("systolic", 0))
            d_diff = float(latest.value_json.get("diastolic", 0)) - float(previous.value_json.get("diastolic", 0))
            return f"{s_diff:+.0f}/{d_diff:+.0f} mmHg"
        if latest.value_num is not None and previous.value_num is not None:
            diff = float(latest.value_num) - float(previous.value_num)
            unit = latest.unit or ""
            return f"{diff:+.1f} {unit}".strip()
        return None

    @staticmethod
    async def retrieve_health_context(
        db: AsyncSession,
        subject_id: str,
    ) -> Tuple[str, List[Dict[str, Any]], Dict[str, Any]]:
        """
        Retrieves de-identified patient health context strictly scoped to subject_id.
        Never includes PII (full_name, email, phone, user_id, DOB, MAC addresses) in context_str.
        """
        data_refs: List[Dict[str, Any]] = []
        context_parts: List[str] = []
        structured: Dict[str, Any] = {
            "vitals": {},
            "missing_metrics": [],
            "outdated_metrics": [],
            "devices": [],
            "medications": [],
            "doses_today": [],
            "meals": [],
        }

        now = datetime.now(timezone.utc)
        start_today = datetime(now.year, now.month, now.day, 0, 0, tzinfo=timezone.utc)
        end_today = start_today + timedelta(days=1)

        # 1. Non-identifying clinical profile context only (no name/email/phone/IDs)
        p_res = await db.execute(select(UserProfile).where(UserProfile.user_id == subject_id))
        prof = p_res.scalar_one_or_none()
        if prof:
            ctx = prof.declared_context or {}
            conditions = ctx.get("conditions", [])
            allergies = ctx.get("allergies", [])
            diet = ctx.get("diet")
            profile_bits = []
            if prof.sex and prof.sex != "unspecified":
                profile_bits.append(f"Sex: {prof.sex}")
            if conditions:
                profile_bits.append(f"Recorded Conditions: {', '.join(conditions)}")
            if allergies:
                profile_bits.append(f"Recorded Allergies: {', '.join(allergies)}")
            if diet:
                profile_bits.append(f"Diet Preference: {diet}")
            if profile_bits:
                context_parts.append("Clinical Profile (De-identified):\n- " + "\n- ".join(profile_bits))

        # 2. De-identified wearable/device inventory for subject_id
        dev_res = await db.execute(
            select(Device).where(Device.user_id == subject_id, Device.removed_at.is_(None))
        )
        devices_by_id: Dict[str, Dict[str, Any]] = {}
        dev_lines: List[str] = []
        for dev in dev_res.scalars().all():
            meta = decode_external_ref(dev.external_ref)
            brand = meta.get("brand")
            model = meta.get("model")
            if dev.registry_id and (not brand or not model):
                reg = (
                    await db.execute(select(DeviceRegistry).where(DeviceRegistry.id == dev.registry_id))
                ).scalar_one_or_none()
                if reg:
                    brand = brand or reg.brand
                    model = model or reg.model

            dev_info = {
                "brand": brand or "Wearable",
                "model": model or "Compatible Device",
                "route": dev.route,
                "status": dev.status,
                "companion_app": meta.get("companion_app"),
                "last_sync_at": _ensure_utc(dev.last_sync_at).strftime("%Y-%m-%d %H:%M UTC")
                if dev.last_sync_at
                else None,
            }
            devices_by_id[dev.id] = dev_info
            structured["devices"].append(dev_info)
            sync_label = dev_info["last_sync_at"] or "never synced"
            dev_lines.append(
                f"- {dev_info['brand']} {dev_info['model']} (route: {dev.route}, status: {dev.status}, last_sync: {sync_label})"
            )

        if dev_lines:
            context_parts.append("Connected Wearables & Sensors (De-identified):\n" + "\n".join(dev_lines))

        # 3. Recent readings per core metric (up to 5 per metric for comparison & trends)
        vital_lines: List[str] = []
        for metric_code in CORE_METRICS:
            r_res = await db.execute(
                select(HealthReading)
                .where(
                    HealthReading.user_id == subject_id,
                    HealthReading.metric_code == metric_code,
                )
                .order_by(desc(HealthReading.measured_at))
                .limit(5)
            )
            rows = list(r_res.scalars().all())
            if not rows:
                vital_lines.append(f"- {metric_code}: Not recorded")
                structured["missing_metrics"].append(metric_code)
                continue

            r0 = rows[0]
            r0_utc = _ensure_utc(r0.measured_at)
            age_hours = round((now - r0_utc).total_seconds() / 3600.0, 1)
            is_outdated = age_hours > STALE_READING_HOURS

            val = AiAssistantService._format_reading_value(r0)
            ts = r0_utc.strftime("%Y-%m-%d %H:%M UTC")
            dev_meta = devices_by_id.get(r0.device_id or "") if r0.device_id else None
            dev_label = (
                f"{dev_meta['brand']} {dev_meta['model']}".strip()
                if dev_meta
                else None
            )
            source_label = _classify_source_label(
                r0.source_type,
                dev_meta["route"] if dev_meta else None,
                r0.origin_app,
            )

            eval_res = await HealthService.evaluate_reading(db, metric_code, r0.value_num, r0.value_json)
            eval_status = eval_res.get("status", "insufficient_data")

            delta_str: Optional[str] = None
            prev_payload: Optional[Dict[str, Any]] = None
            if len(rows) >= 2:
                r1 = rows[1]
                r1_utc = _ensure_utc(r1.measured_at)
                delta_str = AiAssistantService._compute_delta(metric_code, r0, r1)
                prev_payload = {
                    "value": AiAssistantService._format_reading_value(r1),
                    "unit": r1.unit,
                    "recorded_at": r1_utc.strftime("%Y-%m-%d %H:%M UTC"),
                }

            today_total: Optional[float] = None
            if metric_code == "steps":
                today_rows = [
                    float(row.value_num)
                    for row in rows
                    if row.value_num is not None and start_today <= _ensure_utc(row.measured_at) < end_today
                ]
                if today_rows:
                    today_total = round(sum(today_rows), 1)

            sleep_stages_summary: Optional[str] = None
            if metric_code == "sleep":
                if isinstance(r0.value_json, dict) and r0.value_json.get("stages"):
                    sleep_stages_summary = str(r0.value_json.get("stages"))
                elif r0.quality == "health_connect_stages":
                    sleep_stages_summary = "Recorded with sleep stages in Health Connect"

            freshness_tag = f"OUTDATED ({age_hours:.0f}h old)" if is_outdated else f"recent ({age_hours:.1f}h old)"
            if is_outdated:
                structured["outdated_metrics"].append(metric_code)

            meta_bits = [
                f"source: {source_label} ({r0.source_type})",
                f"recorded_at: {ts}",
                f"freshness: {freshness_tag}",
            ]
            if dev_label:
                meta_bits.append(f"device: {dev_label}")
            if r0.origin_app:
                meta_bits.append(f"origin_app: {r0.origin_app}")
            if r0.quality:
                meta_bits.append(f"quality: {r0.quality}")
            if today_total is not None:
                meta_bits.append(f"today_steps_total: {int(today_total) if today_total.is_integer() else today_total}")
            if sleep_stages_summary:
                meta_bits.append(f"stages: {sleep_stages_summary}")
            if delta_str and prev_payload:
                meta_bits.append(f"vs_previous: {prev_payload['value']} ({delta_str})")
            else:
                meta_bits.append("comparison: No prior reading for comparison")
            if eval_status in ("at_risk", "critical"):
                meta_bits.append(f"clinical_flag: {eval_status.upper()}")

            vital_lines.append(f"- {metric_code}: {val} {r0.unit} ({', '.join(meta_bits)})")
            structured["vitals"][metric_code] = {
                "value": val,
                "unit": r0.unit,
                "source_type": r0.source_type,
                "source_label": source_label,
                "device_brand": dev_meta["brand"] if dev_meta else None,
                "device_model": dev_meta["model"] if dev_meta else None,
                "origin_app": r0.origin_app,
                "quality": r0.quality,
                "recorded_at": ts,
                "age_hours": age_hours,
                "is_outdated": is_outdated,
                "eval_status": eval_status,
                "eval_message": eval_res.get("message"),
                "previous": prev_payload,
                "delta": delta_str,
                "history_count": len(rows),
                "today_total": today_total,
                "sleep_stages": sleep_stages_summary,
            }
            data_refs.append({"type": "reading", "id": r0.id, "metric": r0.metric_code})

        context_parts.append("Latest Vital Signs & Wearable Telemetry:\n" + "\n".join(vital_lines))

        # 4. Active medications + MedicationSchedule + Today's DoseEvents
        m_res = await db.execute(
            select(Medication).where(Medication.user_id == subject_id, Medication.active == True)
        )
        meds = m_res.scalars().all()
        if meds:
            med_lines = []
            for m in meds:
                sched_res = await db.execute(
                    select(MedicationSchedule).where(MedicationSchedule.medication_id == m.id)
                )
                schedules = sched_res.scalars().all()
                sched_entries = []
                for s in schedules:
                    times = ", ".join(s.times_local or [])
                    sched_entries.append(
                        f"dose: {s.dose_text}, times: [{times}], tz: {s.tz}"
                    )
                sched_str = "; ".join(sched_entries) if sched_entries else "No schedule times recorded"
                med_lines.append(
                    f"- {m.name} (strength: {m.strength_text or 'not specified'}, form: {m.form or 'not specified'}; {sched_str})"
                )
                structured["medications"].append({
                    "name": m.name,
                    "strength": m.strength_text,
                    "form": m.form,
                    "schedules": [
                        {"dose_text": s.dose_text, "times_local": s.times_local, "tz": s.tz}
                        for s in schedules
                    ],
                })
                data_refs.append({"type": "medication", "id": m.id, "name": m.name})
            context_parts.append("Active Medications & Schedules:\n" + "\n".join(med_lines))
        else:
            context_parts.append("Active Medications & Schedules:\n- No active medications or schedules recorded.")

        dose_res = await db.execute(
            select(DoseEvent, Medication.name, MedicationSchedule.dose_text)
            .join(MedicationSchedule, DoseEvent.schedule_id == MedicationSchedule.id)
            .join(Medication, MedicationSchedule.medication_id == Medication.id)
            .where(
                DoseEvent.user_id == subject_id,
                DoseEvent.due_at >= start_today,
                DoseEvent.due_at < end_today,
            )
            .order_by(DoseEvent.due_at)
        )
        dose_rows = dose_res.all()
        if dose_rows:
            dose_lines = []
            for ev, med_name, dose_text in dose_rows:
                due_str = _ensure_utc(ev.due_at).strftime("%H:%M UTC")
                acted_str = f", acted_at: {_ensure_utc(ev.acted_at).strftime('%H:%M UTC')}" if ev.acted_at else ""
                dose_lines.append(f"- {med_name} ({dose_text}) due at {due_str} — status: {ev.status}{acted_str}")
                structured["doses_today"].append({
                    "medication": med_name,
                    "dose_text": dose_text,
                    "due_at": due_str,
                    "status": ev.status,
                })
            context_parts.append("Today's Scheduled Dose Events:\n" + "\n".join(dose_lines))
        else:
            context_parts.append("Today's Scheduled Dose Events:\n- No dose events logged for today.")

        # 5. Recent meals (last 3)
        meal_res = await db.execute(
            select(Meal).where(Meal.user_id == subject_id).order_by(desc(Meal.eaten_at)).limit(3)
        )
        meals = meal_res.scalars().all()
        if meals:
            meal_lines = []
            for meal in meals:
                kcal = (meal.total_estimate or {}).get("kcal", "N/A")
                meal_lines.append(
                    f"- {meal.meal_type or 'meal'} at {_ensure_utc(meal.eaten_at).strftime('%Y-%m-%d %H:%M UTC')}: {kcal} kcal"
                )
                structured["meals"].append({"meal_type": meal.meal_type, "kcal": kcal})
            context_parts.append("Recent Meals:\n" + "\n".join(meal_lines))

        return "\n\n".join(context_parts), data_refs, structured

    @staticmethod
    def _format_source_details(rec: Dict[str, Any], is_tamil: bool) -> str:
        bits = [
            f"பதிவு நேரம்: {rec['recorded_at']}" if is_tamil else f"recorded at {rec['recorded_at']}",
            f"மூலம்: {rec.get('source_label') or rec['source_type']}"
            if is_tamil
            else f"source: {rec.get('source_label') or rec['source_type']}",
        ]
        if rec.get("device_brand"):
            dev_txt = f"{rec['device_brand']} {rec.get('device_model') or ''}".strip()
            bits.append(f"சாதனம்: {dev_txt}" if is_tamil else f"device: {dev_txt}")
        if rec.get("origin_app"):
            bits.append(f"செயலி: {rec['origin_app']}" if is_tamil else f"app: {rec['origin_app']}")
        if rec.get("quality"):
            bits.append(f"தரம்: {rec['quality']}" if is_tamil else f"quality: {rec['quality']}")
        return ", ".join(bits)

    @staticmethod
    def _build_factual_fallback(
        intent: str,
        is_tamil: bool,
        structured: Dict[str, Any],
        unavailable_reason: Optional[str] = None,
    ) -> str:
        """
        Generates an accurate, intent-specific response directly from verified DB records
        when Gemini is unavailable or LLM_PROVIDER=mock. Never invents data.
        """
        meds = structured.get("medications", [])
        doses = structured.get("doses_today", [])
        vitals = structured.get("vitals", {})

        if intent in ("medication_schedule", "medications_list"):
            if not meds and not doses:
                return (
                    "உங்கள் சுயவிவரத்தில் செயலில் உள்ள மருந்துகள் அல்லது மருந்து அட்டவணைகள் எதுவும் பதிவு செய்யப்படவில்லை."
                    if is_tamil
                    else "No active medications or medication schedule are currently recorded in your profile."
                )

            lines = []
            for m in meds:
                scheds = "; ".join(
                    f"{s['dose_text']} at {', '.join(s['times_local'] or [])} ({s['tz']})"
                    for s in m.get("schedules", [])
                )
                lines.append(
                    f"- {m['name']} ({m.get('strength') or 'strength not specified'}, {m.get('form') or 'form not specified'})"
                    + (f" — Schedule: {scheds}" if scheds else " — No schedule times recorded")
                )
            if doses and intent == "medication_schedule":
                lines.append("")
                lines.append("Today's Dose Events:" if not is_tamil else "இன்றைய மருந்து நிகழ்வுகள்:")
                for d in doses:
                    lines.append(f"- {d['medication']} ({d['dose_text']}) at {d['due_at']} [{d['status']}]")

            header = (
                "உங்கள் பதிவு செய்யப்பட்ட மருந்துகள் மற்றும் அட்டவணை:\n"
                if is_tamil
                else "Your recorded active medications and schedule:\n"
            )
            return header + "\n".join(lines)

        if intent == "steps":
            rec = vitals.get("steps")
            if not rec:
                return (
                    "உங்கள் சுயவிவரத்தில் நடை (Steps) அளவீடுகள் எதுவும் பதிவு செய்யப்படவில்லை. ஸ்மார்ட்வாட்ச் அல்லது Health Connect ஒத்திசைவுக்குப் பிறகு மீண்டும் சரிபார்க்கவும்."
                    if is_tamil
                    else "No step count readings are currently recorded in your profile. Sync your watch or Android Health Connect to inspect daily steps."
                )
            src = AiAssistantService._format_source_details(rec, is_tamil)
            today_val = rec.get("today_total")
            stale_note = (
                f" (கவனம்: இது {rec['age_hours']:.0f} மணி நேரம் பழமையானது — புதுப்பிக்கப்பட்ட ஒத்திசைவு இல்லை.)"
                if (is_tamil and rec.get("is_outdated"))
                else f" (Note: This reading is outdated at {rec['age_hours']:.0f} hours old; no steps synced today.)"
                if rec.get("is_outdated")
                else ""
            )
            if today_val is not None:
                today_disp = int(today_val) if float(today_val).is_integer() else today_val
                return (
                    f"இன்று உங்கள் கணக்கில் பதிவு செய்யப்பட்ட நடைகள்: {today_disp} steps (சமீபத்திய பதிவு: {rec['value']} {rec['unit']}; {src}).{stale_note}"
                    if is_tamil
                    else f"Your recorded steps today total {today_disp} steps (latest synced entry: {rec['value']} {rec['unit']}; {src}).{stale_note}"
                )
            return (
                f"இன்றைய நடைப் பதிவு எதுவும் இல்லை; கடைசியாகப் பதிவான நடை அளவீடு {rec['value']} {rec['unit']} ({src}).{stale_note}"
                if is_tamil
                else f"No steps have been recorded today yet. Your most recent recorded step count is {rec['value']} {rec['unit']} ({src}).{stale_note}"
            )

        if intent == "sleep":
            rec = vitals.get("sleep")
            if not rec:
                return (
                    "உங்கள் சுயவிவரத்தில் தூக்க (Sleep) அளவீடுகள் எதுவும் பதிவு செய்யப்படவில்லை."
                    if is_tamil
                    else "No sleep duration or sleep session readings are currently recorded in your profile."
                )
            src = AiAssistantService._format_source_details(rec, is_tamil)
            try:
                mins = float(rec["value"])
                hrs_txt = f"{int(mins // 60)}h {int(round(mins % 60))}m"
            except Exception:
                hrs_txt = f"{rec['value']} {rec['unit']}"
            stage_note = (
                f" தூக்க நிலைகள்: {rec['sleep_stages']}."
                if (is_tamil and rec.get("sleep_stages"))
                else f" Sleep stages info: {rec['sleep_stages']}."
                if rec.get("sleep_stages")
                else (
                    " (துல்லியமான தூக்க நிலைகள் இணைந்த செயலியில் இருந்து பகிரப்படவில்லை.)"
                    if is_tamil
                    else " (Detailed sleep stages were not provided by the source app.)"
                )
            )
            stale_note = (
                f" கவனம்: இந்தத் தூக்கப் பதிவு {rec['age_hours']:.0f} மணி நேரம் பழமையானது."
                if (is_tamil and rec.get("is_outdated"))
                else f" Note: This sleep record is outdated ({rec['age_hours']:.0f} hours old)."
                if rec.get("is_outdated")
                else ""
            )
            return (
                f"உங்கள் சமீபத்திய தூக்க நேரம்: {hrs_txt} ({rec['value']} {rec['unit']}; {src}).{stage_note}{stale_note}"
                if is_tamil
                else f"Your latest recorded sleep duration is {hrs_txt} ({rec['value']} {rec['unit']}; {src}).{stage_note}{stale_note}"
            )

        if intent in ("bp", "heart_rate", "spo2", "glucose", "body_temp", "respiratory_rate"):
            rec = vitals.get(intent)
            label_en = intent.replace("_", " ")
            if not rec:
                return (
                    f"உங்கள் சுயவிவரத்தில் சமீபத்திய {label_en} அளவீடு எதுவும் பதிவு செய்யப்படவில்லை."
                    if is_tamil
                    else f"No recent {label_en} reading is currently recorded in your profile."
                )
            src = AiAssistantService._format_source_details(rec, is_tamil)
            prev_txt = ""
            if rec.get("previous") and rec.get("delta"):
                prev_txt = (
                    f" முந்தைய அளவீடு ({rec['previous']['value']} {rec['previous']['unit']}) உடன் ஒப்பிடும்போது மாற்றம்: {rec['delta']}."
                    if is_tamil
                    else f" Compared to your previous reading ({rec['previous']['value']} {rec['previous']['unit']} at {rec['previous']['recorded_at']}), the change is {rec['delta']}."
                )
            elif rec.get("history_count", 0) < 2:
                prev_txt = (
                    " ஒப்பீட்டிற்கு முந்தைய அளவீடுகள் போதிய அளவு இல்லை."
                    if is_tamil
                    else " Only one reading is available, so comparison with prior readings is insufficient."
                )
            stale_txt = (
                f" கவனம்: இந்த அளவீடு {rec['age_hours']:.0f} மணி நேரம் பழமையானது."
                if (is_tamil and rec.get("is_outdated"))
                else f" Note: This reading is outdated ({rec['age_hours']:.0f} hours old)."
                if rec.get("is_outdated")
                else ""
            )
            safety_txt = ""
            if rec.get("eval_status") in ("at_risk", "critical"):
                safety_txt = (
                    f" ⚠️ எச்சரிக்கை ({rec['eval_status']}): {rec.get('eval_message') or ''} மருத்துவரை அணுகுவது பரிந்துரைக்கப்படுகிறது."
                    if is_tamil
                    else f" ⚠️ Attention ({rec['eval_status']}): {rec.get('eval_message') or ''} Consider consulting a doctor promptly."
                )
            return (
                f"உங்கள் சமீபத்திய {label_en} அளவீடு: {rec['value']} {rec['unit']} ({src}).{prev_txt}{stale_txt}{safety_txt}"
                if is_tamil
                else f"Your latest {label_en} reading is {rec['value']} {rec['unit']} ({src}).{prev_txt}{stale_txt}{safety_txt}"
            )

        if intent == "comparison":
            comp_lines: List[str] = []
            insufficient_metrics: List[str] = []
            for m in CORE_METRICS:
                rec = vitals.get(m)
                if not rec:
                    insufficient_metrics.append(f"{m} (not recorded)" if not is_tamil else f"{m} (பதிவு இல்லை)")
                elif rec.get("previous") and rec.get("delta"):
                    comp_lines.append(
                        f"- {m}: {rec['value']} {rec['unit']} vs previous {rec['previous']['value']} {rec['previous']['unit']} (change: {rec['delta']}, source: {rec.get('source_label')})"
                        if not is_tamil
                        else f"- {m}: {rec['value']} {rec['unit']} vs முந்தையது {rec['previous']['value']} {rec['previous']['unit']} (மாற்றம்: {rec['delta']})"
                    )
                else:
                    insufficient_metrics.append(
                        f"{m} (only 1 reading)" if not is_tamil else f"{m} (1 அளவீடு மட்டுமே)"
                    )

            if not comp_lines:
                return (
                    "ஒப்பீட்டிற்குப் போதுமான முந்தைய அளவீடுகள் உங்கள் கணக்கில் இல்லை (குறைந்தது 2 அளவீடுகள் தேவை)."
                    if is_tamil
                    else "There are insufficient historical readings to compare across your metrics yet (at least 2 recorded readings per metric are required)."
                )
            header = "உங்கள் சமீபத்திய மற்றும் முந்தைய அளவீடுகளின் ஒப்பீடு:\n" if is_tamil else "Comparison of your latest readings vs. previous readings:\n"
            insuf_note = (
                f"\n\nInsufficient/missing for comparison: {', '.join(insufficient_metrics)}."
                if (insufficient_metrics and not is_tamil)
                else f"\n\nஒப்பீட்டிற்குப் போதிய தரவு இல்லாதவை: {', '.join(insufficient_metrics)}."
                if insufficient_metrics
                else ""
            )
            return header + "\n".join(comp_lines) + insuf_note

        if intent in ("health_summary", "suggestions"):
            summary_lines = []
            flagged_notes = []
            for m in CORE_METRICS:
                if m in vitals:
                    v = vitals[m]
                    stale_tag = " [OUTDATED]" if v.get("is_outdated") else ""
                    summary_lines.append(
                        f"- {m.upper()}: {v['value']} {v['unit']} ({v['recorded_at']}, {v.get('source_label')}){stale_tag}"
                    )
                    if v.get("eval_status") in ("at_risk", "critical"):
                        flagged_notes.append(f"{m}: {v.get('eval_message')}")
                else:
                    summary_lines.append(
                        f"- {m.upper()}: பதிவு செய்யப்படவில்லை" if is_tamil else f"- {m.upper()}: Not recorded"
                    )
            if intent == "suggestions":
                header = (
                    "உங்கள் பதிவு செய்யப்பட்ட தரவுகளின் அடிப்படையிலான பொதுவான நல ஆலோசனைகள் (மருத்துவ ஆலோசனை அல்ல):\n"
                    if is_tamil
                    else "General wellness observations grounded in your recorded data (educational only):\n"
                )
                extra = (
                    "\n\n• தவறாமல் நீர் அருந்தவும், சமச்சீரான உணவு மற்றும் வழக்கமான தூக்க நேரத்தைப் பின்பற்றவும்.\n"
                    "• ஸ்மார்ட்வாட்ச் அளவீடுகள் மருத்துவ தரமானவை அல்ல; சந்தேகத்திற்கிடமான அறிகுறிகள் இருந்தால் மருத்துவரை அணுகவும்."
                    if is_tamil
                    else "\n\n• Maintain steady hydration, balanced meals, consistent sleep hours, and regular watch/Health Connect synchronization.\n"
                    "• Smartwatch metrics are wellness estimates rather than medical-grade diagnostics; discuss concerning trends or missing vitals with a doctor."
                )
                if flagged_notes:
                    extra += (
                        f"\n⚠️ கவனிக்க வேண்டியவை: {'; '.join(flagged_notes)}"
                        if is_tamil
                        else f"\n⚠️ Readings outside reference range: {'; '.join(flagged_notes)}"
                    )
                return header + "\n".join(summary_lines) + extra

            header = (
                "உங்கள் சமீபத்திய உடல்நல அளவீடுகளின் சுருக்கம்:\n"
                if is_tamil
                else "Summary of your latest recorded health readings:\n"
            )
            return header + "\n".join(summary_lines)

        if intent == "general_education":
            return (
                "இரத்த அழுத்தம் என்பது இரத்த நாளங்களின் சுவர்களில் இரத்தம் செலுத்தும் விசையைக் குறிக்கிறது (சிஸ்டாலிக்/டயாஸ்டாலிக் mmHg). சமச்சீரான உணவு, குறைந்த உப்பு மற்றும் வழக்கமான கண்காணிப்பு இதய ஆரோக்கியத்திற்கு உதவும்."
                if is_tamil
                else "Blood pressure measures the force of blood pushing against artery walls, reported as systolic over diastolic in mmHg. Balanced nutrition, moderated sodium intake, regular activity, and routine monitoring support cardiovascular wellness."
            )

        if intent == "nutrition":
            meals = structured.get("meals", [])
            if not meals:
                return (
                    "உங்கள் சுயவிவரத்தில் சமீபத்திய உணவுப் பதிவுகள் எதுவும் இல்லை."
                    if is_tamil
                    else "No recent meals are currently recorded in your profile."
                )
            meal_lines = [f"- {m.get('meal_type') or 'meal'}: {m.get('kcal', 'N/A')} kcal" for m in meals]
            header = "உங்கள் சமீபத்திய உணவுப் பதிவுகள்:\n" if is_tamil else "Your recently recorded meals:\n"
            return header + "\n".join(meal_lines)

        return (
            "உங்கள் கேள்விக்கு பதிலளிக்க நான் தயாராக உள்ளேன். மருந்து அட்டவணை, இரத்த அழுத்தம், இதய துடிப்பு, SpO2, நடை (steps), தூக்கம் (sleep), உணவு அல்லது உடல்நல சுருக்கம் பற்றி கேட்கலாம்."
            if is_tamil
            else "I can help explain your recorded vitals (blood pressure, heart rate, SpO2, steps, sleep, glucose, temperature), active medication schedules, nutrition, or general health concepts. Please ask a specific question."
        )

    @staticmethod
    async def process_chat(
        db: AsyncSession,
        user_id: str,
        subject_id: str,
        message: str,
        language: str = "en",
        conversation_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        is_tamil = language.startswith("ta")

        # 1. Check for acute emergency (always deterministic, bypasses LLM)
        if AiAssistantService.check_emergency(message):
            emergency_text = (
                "🚨 **EMERGENCY ASSISTANCE TRIGGERED** 🚨\n\n"
                "Your query indicates acute, potentially life-threatening symptoms. "
                "The system has bypassed AI processing.\n\n"
                "👉 Please tap the **EMERGENCY SOS** button immediately or call **112** for emergency medical services."
                if not is_tamil
                else "🚨 **அவசர உதவி தேவைப்படுகிறது** 🚨\n\n"
                "உங்கள் செய்தி அவசர அல்லது உயிருக்கு ஆபத்தான அறிகுறிகளைக் குறிக்கிறது. "
                "கணினி AI செயலாக்கத்தைத் தவிர்த்துள்ளது.\n\n"
                "👉 உடனடியாக **அவசர உதவி SOS** பொத்தானை அழுத்தவும் அல்லது **112** மருத்துவ அவசர எண்ணை அழைக்கவும்."
            )
            return {
                "message": emergency_text,
                "is_emergency": True,
                "safety_outcome": "emergency_escalation",
                "data_refs": [],
                "ai_generated": False,
            }

        # 2. Check for clinical diagnosis or prescription/dosing requests (always deterministic)
        if AiAssistantService.check_diagnosis_or_prescription(message):
            refusal_text = (
                "I cannot provide a medical diagnosis or prescribe or alter medication dosages. "
                "As an AI Health Assistant, I can only explain your recorded measurements and lifestyle wellness habits. "
                "For diagnosis and medication changes, please speak with your licensed physician."
                if not is_tamil
                else "என்னால் மருத்துவ நோயறிதலை வழங்கவோ, மருந்துகள் மற்றும் அளவுகளை மாற்ற பரிந்துரைக்கவோ முடியாது. "
                "ஒரு AI உதவியாளராக, உங்கள் உடல்நல அளவீடுகளையும் ஆரோக்கிய பழக்கங்களையும் மட்டுமே விளக்க முடியும். "
                "நோயறிதல் மற்றும் மருந்து மாற்றங்களுக்கு உங்கள் மருத்துவரை அணுகவும்."
            )
            refusal_text += DISCLAIMER_TA if is_tamil else DISCLAIMER_EN
            return {
                "message": refusal_text,
                "is_emergency": False,
                "safety_outcome": "refused_clinical_claim",
                "data_refs": [],
                "ai_generated": True,
            }

        # 3. Verify conversation ownership (if continuing an existing conversation) & load history
        history: List[Dict[str, str]] = []
        conv_id: Optional[str] = None
        if conversation_id:
            conv_res = await db.execute(
                select(AiConversation).where(
                    AiConversation.id == conversation_id,
                    AiConversation.user_id == user_id,
                    AiConversation.subject_user_id == subject_id,
                    AiConversation.deleted_at.is_(None),
                )
            )
            existing_conv = conv_res.scalar_one_or_none()
            if not existing_conv:
                raise AppException(
                    code="conversation_not_found",
                    message="Conversation not found or access denied.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
            conv_id = existing_conv.id
            hist_res = await db.execute(
                select(AiMessage)
                .where(AiMessage.conversation_id == conv_id)
                .order_by(desc(AiMessage.created_at))
                .limit(6)
            )
            for msg_row in reversed(hist_res.scalars().all()):
                history.append({"role": msg_row.role, "content": msg_row.content})

        # 4. FAQ-first lookup: return verified JSON answer + safety note + source without calling Gemini
        faq_match = FaqService.match_question(message=message, preferred_language=language)
        if faq_match:
            faq_rec, faq_lang, faq_score = faq_match
            faq_text = FaqService.format_faq_response(faq_rec, faq_lang)
            faq_source = faq_rec.get("source") or {}
            faq_refs = [
                {
                    "type": "faq",
                    "faq_id": faq_rec.get("faq_id"),
                    "category": faq_rec.get("category"),
                    "source_title": faq_source.get("title"),
                    "source_url": faq_source.get("url"),
                    "confidence": faq_score,
                }
            ]

            if not conv_id:
                conv = AiConversation(user_id=user_id, subject_user_id=subject_id, language=faq_lang)
                db.add(conv)
                await db.flush()
                conv_id = conv.id

            db.add(AiMessage(conversation_id=conv_id, role="user", content=message, model="user"))
            db.add(AiMessage(
                conversation_id=conv_id,
                role="assistant",
                content=faq_text,
                data_refs=faq_refs,
                safety_outcome="faq_matched",
                model="faq-knowledge-base",
            ))
            await db.commit()

            return {
                "conversation_id": conv_id,
                "message": faq_text,
                "data_refs": faq_refs,
                "faq": {
                    "faq_id": faq_rec.get("faq_id"),
                    "category": faq_rec.get("category"),
                    "language": faq_lang,
                    "safety_note": (faq_rec.get("safety_note") or {}).get(faq_lang),
                    "source": faq_source,
                    "confidence": faq_score,
                },
                "safety_outcome": "faq_matched",
                "ai_generated": False,
            }

        # 5. Retrieve de-identified, subject-scoped health context & separate educational RAG context
        intent = AiAssistantService.classify_intent(message)
        context_str, data_refs, structured = await AiAssistantService.retrieve_health_context(db, subject_id)
        knowledge_str, rag_refs = FaqService.retrieve_related_knowledge(message=message, preferred_language=language)

        # 6. Call Gemini Flash when configured, otherwise safe factual fallback
        safety_outcome = "passed"
        model_used = "smart-health-assistant-v1"
        response_text: Optional[str] = None

        if settings.LLM_PROVIDER.lower() == "gemini":
            gemini_text, status_or_model = await GeminiProvider.generate_response(
                user_message=message,
                intent=intent,
                language=language,
                deidentified_context=context_str,
                history=history,
                knowledge_context=knowledge_str or None,
            )
            if gemini_text:
                response_text = gemini_text
                model_used = status_or_model
            else:
                safety_outcome = "fallback"
                model_used = f"fallback-{status_or_model}"
                response_text = AiAssistantService._build_factual_fallback(
                    intent=intent,
                    is_tamil=is_tamil,
                    structured=structured,
                    unavailable_reason=status_or_model,
                )
        else:
            response_text = AiAssistantService._build_factual_fallback(
                intent=intent,
                is_tamil=is_tamil,
                structured=structured,
            )

        response_text += DISCLAIMER_TA if is_tamil else DISCLAIMER_EN
        combined_refs = data_refs + rag_refs

        # 7. Persist conversation and messages
        if not conv_id:
            conv = AiConversation(user_id=user_id, subject_user_id=subject_id, language=language)
            db.add(conv)
            await db.flush()
            conv_id = conv.id

        user_msg = AiMessage(conversation_id=conv_id, role="user", content=message, model="user")
        ai_msg = AiMessage(
            conversation_id=conv_id,
            role="assistant",
            content=response_text,
            data_refs=combined_refs,
            safety_outcome=safety_outcome,
            model=model_used,
        )
        db.add(user_msg)
        db.add(ai_msg)
        await db.commit()

        return {
            "conversation_id": conv_id,
            "message": response_text,
            "data_refs": combined_refs,
            "safety_outcome": safety_outcome,
            "ai_generated": True,
        }
