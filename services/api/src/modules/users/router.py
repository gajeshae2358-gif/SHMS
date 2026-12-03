import json
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import desc, select
from src.core.database import get_db
from src.core.dependencies import get_current_user
from src.core.models import (
    Alert,
    Consent,
    Device,
    DoseEvent,
    EmergencyContact,
    HealthReading,
    Meal,
    Medication,
    Report,
    User,
    UserProfile,
    UserSetting,
)
from src.core.exceptions import AppException
from src.modules.users.schemas import (
    UpdateUserRequest, ProfileRequest, SettingsUpdateRequest, ConsentRequest
)

router = APIRouter(prefix="/users", tags=["User Management"])

@router.get("/me")
async def get_me(user: User = Depends(get_current_user)):
    return {
        "data": {
            "id": user.id,
            "email": user.email,
            "phone": user.phone_e164,
            "status": user.status,
            "created_at": user.created_at.isoformat() if user.created_at else None
        }
    }

@router.patch("/me")
async def update_me(req: UpdateUserRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if req.email:
        user.email = req.email.lower()
    if req.phone:
        user.phone_e164 = req.phone
    await db.commit()
    return {"data": {"id": user.id, "email": user.email, "phone": user.phone_e164}}

@router.get("/me/profile")
async def get_profile(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(UserProfile).where(UserProfile.user_id == user.id))
    profile = res.scalar_one_or_none()
    if not profile:
        profile = UserProfile(user_id=user.id, full_name="User")
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
    return {
        "data": {
            "user_id": profile.user_id,
            "full_name": profile.full_name,
            "date_of_birth": profile.date_of_birth.isoformat() if profile.date_of_birth else None,
            "sex": profile.sex,
            "height_cm": profile.height_cm,
            "weight_kg": profile.weight_kg,
            "declared_context": profile.declared_context or {},
            "emergency_info": profile.emergency_info or {}
        }
    }

@router.put("/me/profile")
async def update_profile(req: ProfileRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(UserProfile).where(UserProfile.user_id == user.id))
    profile = res.scalar_one_or_none()
    if not profile:
        profile = UserProfile(user_id=user.id, full_name=req.full_name)
        db.add(profile)
    profile.full_name = req.full_name
    profile.date_of_birth = req.date_of_birth
    profile.sex = req.sex
    profile.height_cm = req.height_cm
    profile.weight_kg = req.weight_kg
    if req.declared_context is not None:
        profile.declared_context = req.declared_context
    if req.emergency_info is not None:
        profile.emergency_info = req.emergency_info
    await db.commit()
    return {"data": {"message": "Profile updated successfully."}}

@router.get("/me/settings")
async def get_settings(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(UserSetting).where(UserSetting.user_id == user.id))
    sett = res.scalar_one_or_none()
    if not sett:
        sett = UserSetting(user_id=user.id)
        db.add(sett)
        await db.commit()
        await db.refresh(sett)
    return {
        "data": {
            "language": sett.language,
            "theme": sett.theme,
            "font_scale": sett.font_scale,
            "high_contrast": sett.high_contrast,
            "simple_mode": sett.simple_mode,
            "units": sett.units
        }
    }

@router.patch("/me/settings")
async def update_settings(req: SettingsUpdateRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(UserSetting).where(UserSetting.user_id == user.id))
    sett = res.scalar_one_or_none()
    if not sett:
        sett = UserSetting(user_id=user.id)
        db.add(sett)
    if req.language is not None:
        sett.language = req.language
    if req.theme is not None:
        sett.theme = req.theme
    if req.font_scale is not None:
        sett.font_scale = req.font_scale
    if req.high_contrast is not None:
        sett.high_contrast = req.high_contrast
    if req.simple_mode is not None:
        sett.simple_mode = req.simple_mode
    if req.units is not None:
        sett.units = req.units
    await db.commit()
    return {"data": {"message": "Settings updated successfully."}}

@router.get("/me/consents")
async def get_consents(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Consent).where(Consent.user_id == user.id))
    consents = res.scalars().all()
    return {
        "data": [
            {
                "id": c.id,
                "purpose": c.purpose,
                "policy_version": c.policy_version,
                "granted": c.granted,
                "recorded_at": c.recorded_at.isoformat()
            }
            for c in consents
        ]
    }

@router.post("/me/consents", status_code=status.HTTP_201_CREATED)
async def create_consent(req: ConsentRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    c = Consent(
        user_id=user.id,
        purpose=req.purpose,
        granted=req.granted,
        policy_version=req.policy_version or "1.0",
        source="app"
    )
    db.add(c)
    await db.commit()
    return {"data": {"message": "Consent recorded.", "id": c.id}}

@router.post("/me/data-export", status_code=status.HTTP_202_ACCEPTED)
async def request_data_export(user: User = Depends(get_current_user)):
    return {
        "data": {
            "job_id": "job-" + user.id[:8],
            "status": "ready",
            "estimated_completion_minutes": 0,
            "download_url": "/api/v1/users/me/data-export/download",
        }
    }


@router.get("/me/data-export/download")
async def download_data_export(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    profile = (await db.execute(select(UserProfile).where(UserProfile.user_id == user.id))).scalar_one_or_none()
    sett = (await db.execute(select(UserSetting).where(UserSetting.user_id == user.id))).scalar_one_or_none()
    consents = (await db.execute(select(Consent).where(Consent.user_id == user.id))).scalars().all()
    readings = (
        await db.execute(
            select(HealthReading)
            .where(HealthReading.user_id == user.id)
            .order_by(desc(HealthReading.measured_at))
        )
    ).scalars().all()
    alerts = (await db.execute(select(Alert).where(Alert.user_id == user.id))).scalars().all()
    meds = (await db.execute(select(Medication).where(Medication.user_id == user.id))).scalars().all()
    doses = (await db.execute(select(DoseEvent).where(DoseEvent.user_id == user.id))).scalars().all()
    meals = (await db.execute(select(Meal).where(Meal.user_id == user.id))).scalars().all()
    devices = (await db.execute(select(Device).where(Device.user_id == user.id))).scalars().all()
    contacts = (await db.execute(select(EmergencyContact).where(EmergencyContact.user_id == user.id))).scalars().all()
    reports = (await db.execute(select(Report).where(Report.user_id == user.id))).scalars().all()

    archive = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "compliance": "DPDP Act 2023 Portable Health Record Export",
        "account": {
            "id": user.id,
            "email": user.email,
            "phone": user.phone_e164,
            "status": user.status,
            "created_at": user.created_at.isoformat() if user.created_at else None,
        },
        "profile": {
            "full_name": profile.full_name if profile else None,
            "date_of_birth": profile.date_of_birth.isoformat() if (profile and profile.date_of_birth) else None,
            "sex": profile.sex if profile else None,
            "declared_context": profile.declared_context if profile else {},
        },
        "settings": {
            "language": sett.language if sett else "en",
            "theme": sett.theme if sett else "dark",
            "simple_mode": sett.simple_mode if sett else False,
            "high_contrast": sett.high_contrast if sett else False,
        },
        "consents": [
            {"purpose": c.purpose, "granted": c.granted, "recorded_at": c.recorded_at.isoformat()}
            for c in consents
        ],
        "health_readings": [
            {
                "id": r.id,
                "metric": r.metric_code,
                "value": r.value_json if r.value_json is not None else r.value_num,
                "unit": r.unit,
                "source_type": r.source_type,
                "measured_at": r.measured_at.isoformat(),
            }
            for r in readings
        ],
        "alerts": [
            {"id": a.id, "severity": a.severity, "status": a.status, "created_at": a.created_at.isoformat()}
            for a in alerts
        ],
        "medications": [
            {"id": m.id, "name": m.name, "strength": m.strength_text, "form": m.form, "active": m.active}
            for m in meds
        ],
        "dose_events": [
            {"id": d.id, "status": d.status, "due_at": d.due_at.isoformat(), "acted_at": d.acted_at.isoformat() if d.acted_at else None}
            for d in doses
        ],
        "meals": [
            {"id": m.id, "meal_type": m.meal_type, "eaten_at": m.eaten_at.isoformat(), "total_estimate": m.total_estimate}
            for m in meals
        ],
        "devices": [
            {"id": d.id, "display_name": d.display_name, "route": d.route, "status": d.status}
            for d in devices
        ],
        "emergency_contacts": [
            {"id": c.id, "name": c.name, "phone": c.phone_e164, "relationship": c.contact_relationship, "priority": c.priority}
            for c in contacts
        ],
        "reports": [
            {"id": r.id, "kind": r.kind, "period_start": r.period_start.isoformat(), "period_end": r.period_end.isoformat()}
            for r in reports
        ],
    }

    filename = f"shms-dpdp-export-{user.id[:8]}.json"
    return Response(
        content=json.dumps(archive, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

@router.delete("/me", status_code=status.HTTP_202_ACCEPTED)
async def delete_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    user.status = "deletion_requested"
    user.deleted_at = datetime.now(timezone.utc)
    await db.commit()
    return {"data": {"message": "Account deletion scheduled. Grace period of 30 days active."}}

