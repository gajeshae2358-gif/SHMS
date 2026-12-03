import uuid
from datetime import datetime, timezone, date, time, timedelta
from typing import Optional, List
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, desc, func
from src.core.database import get_db
from src.core.dependencies import get_current_user, verify_subject_access
from src.core.models import Medication, MedicationSchedule, DoseEvent, User
from src.core.exceptions import AppException
from src.modules.medication.schemas import (
    MedicationCreateRequest, MedicationUpdateRequest, DoseStatusUpdateRequest, RefillRequest
)

router = APIRouter(prefix="/medications", tags=["Medications"])

@router.get("")
async def list_medications(
    active: Optional[bool] = Query(None),
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "medication", db)
    q = select(Medication).where(Medication.user_id == target_user_id)
    if active is not None:
        q = q.where(Medication.active == active)
    res = await db.execute(q)
    meds = res.scalars().all()
    
    result = []
    for m in meds:
        # Load schedules
        s_res = await db.execute(select(MedicationSchedule).where(MedicationSchedule.medication_id == m.id))
        schedules = s_res.scalars().all()
        result.append({
            "id": m.id,
            "name": m.name,
            "strength_text": m.strength_text,
            "form": m.form,
            "quantity_on_hand": m.quantity_on_hand,
            "active": m.active,
            "schedules": [
                {
                    "id": s.id,
                    "dose_text": s.dose_text,
                    "times_local": s.times_local,
                    "days_of_week": s.days_of_week
                }
                for s in schedules
            ]
        })
    return {"data": result}

@router.post("", status_code=status.HTTP_201_CREATED)
async def create_medication(
    req: MedicationCreateRequest,
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "medication", db)
    med = Medication(
        user_id=target_user_id,
        name=req.name,
        strength_text=req.strength_text,
        form=req.form or "tablet",
        quantity_on_hand=req.quantity_on_hand,
        start_date=req.start_date or date.today(),
        end_date=req.end_date,
        active=True
    )
    db.add(med)
    await db.flush()

    sched = MedicationSchedule(
        medication_id=med.id,
        dose_text=req.strength_text or "1 dose",
        times_local=req.times,
        days_of_week=req.days or [0, 1, 2, 3, 4, 5, 6],
        tz=req.tz or "Asia/Kolkata",
        grace_minutes=60
    )
    db.add(sched)
    await db.flush()

    # Create today's initial dose events
    today = date.today()
    for t_str in req.times:
        h, m = map(int, t_str.split(":"))
        due = datetime(today.year, today.month, today.day, h, m, tzinfo=timezone.utc)
        dose = DoseEvent(
            schedule_id=sched.id,
            user_id=target_user_id,
            due_at=due,
            status="pending"
        )
        db.add(dose)

    await db.commit()
    await db.refresh(med)
    return {"data": {"id": med.id, "name": med.name, "message": "Medication and schedule saved."}}

@router.get("/doses")
async def list_daily_doses(
    date_str: Optional[str] = Query(None, alias="date"),
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "medication", db)
    target_date = date.fromisoformat(date_str) if date_str else date.today()
    start_dt = datetime(target_date.year, target_date.month, target_date.day, 0, 0, tzinfo=timezone.utc)
    end_dt = start_dt + timedelta(days=1)

    q = (
        select(DoseEvent, Medication.name, Medication.strength_text, Medication.form)
        .join(MedicationSchedule, DoseEvent.schedule_id == MedicationSchedule.id)
        .join(Medication, MedicationSchedule.medication_id == Medication.id)
        .where(
            DoseEvent.user_id == target_user_id,
            DoseEvent.due_at >= start_dt,
            DoseEvent.due_at < end_dt
        )
        .order_by(DoseEvent.due_at)
    )
    res = await db.execute(q)
    rows = res.all()

    items = []
    for dose, med_name, strength, form in rows:
        items.append({
            "id": dose.id,
            "medication_name": med_name,
            "strength": strength,
            "form": form,
            "due_at": dose.due_at.isoformat(),
            "status": dose.status,
            "acted_at": dose.acted_at.isoformat() if dose.acted_at else None,
            "reason": dose.reason
        })
    return {"data": items}

@router.post("/doses/{id}/status")
async def update_dose_status(
    id: str,
    req: DoseStatusUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    res = await db.execute(select(DoseEvent).where(DoseEvent.id == id))
    dose = res.scalar_one_or_none()
    if not dose:
        raise AppException(code="dose_not_found", message="Dose event not found.", status_code=status.HTTP_404_NOT_FOUND)
    await verify_subject_access(user, dose.user_id, "medication", db)

    dose.status = req.status
    dose.acted_at = datetime.now(timezone.utc)
    dose.reason = req.reason
    await db.commit()
    return {"data": {"message": f"Dose marked as {req.status}."}}

@router.get("/adherence")
async def get_adherence(
    period: str = Query("30d"),
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "medication", db)
    days = 30 if period == "30d" else (7 if period == "7d" else 90)
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)

    q = select(DoseEvent.status, func.count(DoseEvent.id)).where(
        DoseEvent.user_id == target_user_id,
        DoseEvent.due_at >= cutoff
    ).group_by(DoseEvent.status)
    res = await db.execute(q)
    counts = dict(res.all())
    taken = counts.get("taken", 0)
    skipped = counts.get("skipped", 0)
    missed = counts.get("missed", 0)
    total = taken + skipped + missed
    rate = round((taken / total * 100), 1) if total > 0 else 100.0

    return {
        "data": {
            "period": period,
            "adherence_rate": rate,
            "taken": taken,
            "skipped": skipped,
            "missed": missed,
            "total_doses": total
        }
    }

@router.post("/{id}/refill")
async def refill_medication(
    id: str,
    req: RefillRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    res = await db.execute(select(Medication).where(Medication.id == id))
    med = res.scalar_one_or_none()
    if not med:
        raise AppException(code="medication_not_found", message="Medication not found.", status_code=status.HTTP_404_NOT_FOUND)
    await verify_subject_access(user, med.user_id, "medication", db)
    med.quantity_on_hand = (med.quantity_on_hand or 0) + req.quantity
    await db.commit()
    return {
        "data": {
            "quantity_on_hand": med.quantity_on_hand,
            "message": "Refill updated successfully."
        }
    }

