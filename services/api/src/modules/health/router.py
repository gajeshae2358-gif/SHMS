import uuid
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, func
from sqlalchemy.orm.attributes import flag_modified
from typing import Optional, List
from datetime import datetime, timezone, timedelta, date
from src.core.database import get_db
from src.core.dependencies import get_current_user, verify_subject_access, get_user_roles
from src.core.models import HealthReading, MetricType, ReferenceRule, Alert, User, ReadingAggregate, UserProfile, FamilyLink, UserRole, Notification, AuditLog
from src.core.exceptions import AppException
from src.modules.health.schemas import ReadingCreateRequest, ReadingUpdateRequest, AlertAcknowledgeRequest, AlertSuggestionRequest, CaregiverAlertCandidateRequest
from src.modules.health.service import HealthService

router = APIRouter(prefix="/health", tags=["Health Monitoring"])

@router.get("/metrics")
async def list_metrics(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(MetricType))
    metrics = res.scalars().all()
    return {
        "data": [
            {
                "code": m.code,
                "display_name": m.display_name,
                "canonical_unit": m.canonical_unit,
                "value_schema": m.value_schema,
                "plausibility": m.plausibility
            }
            for m in metrics
        ]
    }

@router.get("/readings")
async def list_readings(
    metric: Optional[str] = Query(None),
    subject_id: Optional[str] = Query(None),
    limit: int = Query(50, le=200),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "vitals", db)
    q = select(HealthReading).where(HealthReading.user_id == target_user_id)
    if metric:
        q = q.where(HealthReading.metric_code == metric)
    q = q.order_by(desc(HealthReading.measured_at)).limit(limit)
    res = await db.execute(q)
    rows = res.scalars().all()
    return {
        "data": {
            "items": [
                {
                    "id": r.id,
                    "metric": r.metric_code,
                    "value": r.value_json if r.value_json is not None else r.value_num,
                    "unit": r.unit,
                    "source_type": r.source_type,
                    "quality": r.quality,
                    "origin_app": r.origin_app,
                    "measured_at": r.measured_at.isoformat()
                }
                for r in rows
            ]
        }
    }

@router.post("/readings", status_code=status.HTTP_201_CREATED)
async def add_reading(
    req: ReadingCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, req.subject_id, "vitals", db)
    entered_by = user.id if target_user_id != user.id else None
    reading, evaluation = await HealthService.record_reading(
        db=db,
        user_id=target_user_id,
        metric=req.metric,
        value=req.value,
        unit=req.unit,
        measured_at=req.measured_at,
        source_type=req.source_type or "manual",
        source_record_id=req.source_record_id,
        entered_by=entered_by,
        note=req.note
    )
    return {
        "data": {
            "id": reading.id,
            "metric": reading.metric_code,
            "value": reading.value_json if reading.value_json is not None else reading.value_num,
            "unit": reading.unit,
            "source_type": reading.source_type,
            "measured_at": reading.measured_at.isoformat(),
            "status": evaluation
        }
    }

@router.get("/readings/{id}")
async def get_reading(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(HealthReading).where(HealthReading.id == id))
    r = res.scalar_one_or_none()
    if not r:
        raise AppException(code="reading_not_found", message="Reading record not found.", status_code=status.HTTP_404_NOT_FOUND)
    await verify_subject_access(user, r.user_id, "vitals", db)
    eval_res = await HealthService.evaluate_reading(db, r.metric_code, r.value_num, r.value_json)
    return {
        "data": {
            "id": r.id,
            "metric": r.metric_code,
            "value": r.value_json if r.value_json is not None else r.value_num,
            "unit": r.unit,
            "source_type": r.source_type,
            "measured_at": r.measured_at.isoformat(),
            "status": eval_res
        }
    }

@router.patch("/readings/{id}")
async def edit_reading(id: str, req: ReadingUpdateRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(HealthReading).where(HealthReading.id == id, HealthReading.user_id == user.id))
    r = res.scalar_one_or_none()
    if not r:
        raise AppException(code="reading_not_found", message="Reading not found.", status_code=status.HTTP_404_NOT_FOUND)
    if r.source_type == "device":
        raise AppException(code="immutable_device_reading", message="Device readings are immutable and cannot be modified.", status_code=status.HTTP_409_CONFLICT)
    if req.value is not None:
        if isinstance(req.value, dict):
            r.value_json = req.value
        else:
            r.value_num = float(req.value)
    await db.commit()
    return {"data": {"message": "Reading updated successfully."}}

@router.delete("/readings/{id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_reading(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(HealthReading).where(HealthReading.id == id, HealthReading.user_id == user.id))
    r = res.scalar_one_or_none()
    if not r:
        raise AppException(code="reading_not_found", message="Reading not found.", status_code=status.HTTP_404_NOT_FOUND)
    if r.source_type == "device":
        raise AppException(code="immutable_device_reading", message="Device readings cannot be deleted manually.", status_code=status.HTTP_409_CONFLICT)
    await db.delete(r)
    await db.commit()
    return None

@router.get("/summary/daily")
async def get_daily_summary(
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "vitals", db)
    # Fetch latest reading for each core metric
    metrics = ["heart_rate", "bp", "spo2", "body_temp", "glucose", "respiratory_rate", "steps"]
    latest_vitals = {}
    for m in metrics:
        q = select(HealthReading).where(HealthReading.user_id == target_user_id, HealthReading.metric_code == m).order_by(desc(HealthReading.measured_at)).limit(1)
        res = await db.execute(q)
        r = res.scalar_one_or_none()
        if r:
            status_eval = await HealthService.evaluate_reading(db, r.metric_code, r.value_num, r.value_json)
            latest_vitals[m] = {
                "id": r.id,
                "value": r.value_json if r.value_json is not None else r.value_num,
                "unit": r.unit,
                "measured_at": r.measured_at.isoformat(),
                "source_type": r.source_type,
                "status": status_eval["status"],
                "status_message": status_eval["message"]
            }

    # Fetch open alert count
    alert_q = select(func.count(Alert.id)).where(Alert.user_id == target_user_id, Alert.status == "open")
    alert_res = await db.execute(alert_q)
    open_alerts_count = alert_res.scalar() or 0

    return {
        "data": {
            "vitals": latest_vitals,
            "open_alerts_count": open_alerts_count,
            "freshness": "live",
            "date": date.today().isoformat()
        }
    }

@router.get("/trends")
async def get_trends(
    metric: str = Query(...),
    period: str = Query("7d"),
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_user_id = await verify_subject_access(user, subject_id, "vitals", db)
    days = 7 if period == "7d" else (30 if period == "30d" else 90)
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)

    q = select(HealthReading).where(
        HealthReading.user_id == target_user_id,
        HealthReading.metric_code == metric,
        HealthReading.measured_at >= cutoff
    ).order_by(HealthReading.measured_at)
    res = await db.execute(q)
    readings = res.scalars().all()

    values = [r.value_num for r in readings if r.value_num is not None]
    stats = {
        "metric": metric,
        "period": period,
        "count": len(readings),
        "min": min(values) if values else None,
        "max": max(values) if values else None,
        "avg": round(sum(values) / len(values), 1) if values else None,
        "direction": "stable" if len(values) < 2 else ("up" if values[-1] > values[0] else "down"),
        "points": [
            {
                "measured_at": r.measured_at.isoformat(),
                "value": r.value_json if r.value_json is not None else r.value_num,
                "source_type": r.source_type
            }
            for r in readings
        ]
    }
    return {"data": stats}

@router.get("/alerts")
async def list_alerts(
    status: Optional[str] = Query(None),
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    roles = await get_user_roles(user.id, db)
    is_admin = "admin" in roles
    is_caregiver = "caregiver" in roles

    if subject_id:
        target_user_id = await verify_subject_access(user, subject_id, "sos_alerts", db)
        q = select(Alert).where(Alert.user_id == target_user_id)
    elif is_admin:
        q = select(Alert)
    elif is_caregiver:
        links_res = await db.execute(
            select(FamilyLink.owner_id).where(
                FamilyLink.member_id == user.id,
                FamilyLink.member_role == "caregiver",
                FamilyLink.status == "active",
            )
        )
        linked_ids = [uid for uid in links_res.scalars().all() if uid]
        if not linked_ids:
            return {"data": []}
        q = select(Alert).where(Alert.user_id.in_(linked_ids))
    else:
        q = select(Alert).where(Alert.user_id == user.id)

    if status:
        q = q.where(Alert.status == status)
    q = q.order_by(desc(Alert.created_at))
    res = await db.execute(q)
    alerts = res.scalars().all()

    items = []
    for a in alerts:
        msg_obj = a.message if isinstance(a.message, dict) else {}
        target_caretaker_ids = msg_obj.get("target_caretaker_ids") or []
        # Strict caretaker isolation: if admin targeted specific caretaker(s), only show to those caretakers
        if not is_admin and is_caregiver and target_caretaker_ids and user.id not in target_caretaker_ids:
            continue

        prof_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == a.user_id))
        cand_name = prof_res.scalar_one_or_none() or "Candidate"
        items.append({
            "id": a.id,
            "user_id": a.user_id,
            "candidate_id": a.user_id,
            "candidate_name": cand_name,
            "reading_id": a.reading_id,
            "severity": a.severity,
            "message": a.message,
            "target_caretaker_ids": target_caretaker_ids,
            "suggestions": msg_obj.get("suggestions") or [],
            "status": a.status,
            "created_at": a.created_at.isoformat(),
            "acknowledged_at": a.acknowledged_at.isoformat() if a.acknowledged_at else None
        })
    return {"data": items}

@router.post("/alerts/candidate", status_code=status.HTTP_201_CREATED)
async def create_candidate_alert_by_caretaker(
    req: CaregiverAlertCandidateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    roles = await get_user_roles(user.id, db)
    is_admin = "admin" in roles
    is_caregiver = "caregiver" in roles
    if not is_caregiver and not is_admin:
        raise AppException(
            code="forbidden_caretaker_only",
            message="Only caretakers or administrators can send alerts to candidates.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    cand_res = await db.execute(select(User).where(User.id == req.candidate_id, User.deleted_at.is_(None)))
    candidate = cand_res.scalar_one_or_none()
    if not candidate:
        raise AppException(code="candidate_not_found", message="Candidate not found.", status_code=status.HTTP_404_NOT_FOUND)

    # Strictly enforce that Caretaker can alert ONLY their assigned candidate
    await verify_subject_access(user, req.candidate_id, "sos_alerts", db)

    ct_prof_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == user.id))
    sender_name = ct_prof_res.scalar_one_or_none() or ("Admin" if is_admin else "Caretaker")

    cand_prof_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == req.candidate_id))
    candidate_name = cand_prof_res.scalar_one_or_none() or "Candidate"

    severity = req.severity if req.severity in ("critical", "at_risk", "attention") else "at_risk"
    clean_msg = req.message.strip()
    alert_text = f"[{sender_name}] {clean_msg}"

    alert = Alert(
        user_id=req.candidate_id,
        severity=severity,
        message={
            "en": alert_text,
            "ta": alert_text,
            "target_caretaker_ids": [user.id] if is_caregiver and not is_admin else [],
            "dispatched_by": user.id,
            "dispatched_by_name": sender_name,
            "suggestions": [],
        },
        status="open",
    )
    db.add(alert)
    await db.flush()

    # Deliver notification ONLY to that alerted Candidate
    db.add(Notification(
        user_id=req.candidate_id,
        type="alert",
        payload={
            "alert_id": alert.id,
            "candidate_id": req.candidate_id,
            "candidate_name": candidate_name,
            "caretaker_id": user.id,
            "caretaker_name": sender_name,
            "severity": severity,
            "message": clean_msg,
            "kind": "caretaker_alert",
        },
    ))

    db.add(AuditLog(
        actor_id=user.id,
        subject_id=req.candidate_id,
        action="caretaker_alert_candidate",
        detail={
            "alert_id": alert.id,
            "candidate_id": req.candidate_id,
            "severity": severity,
        },
    ))

    await db.commit()
    return {
        "data": {
            "alert_id": alert.id,
            "candidate_id": req.candidate_id,
            "candidate_name": candidate_name,
            "sender_name": sender_name,
            "severity": severity,
            "message": clean_msg,
        }
    }


@router.post("/alerts/{id}/acknowledge")
async def acknowledge_alert(id: str, req: AlertAcknowledgeRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Alert).where(Alert.id == id))
    alert = res.scalar_one_or_none()
    if not alert:
        raise AppException(code="alert_not_found", message="Alert not found.", status_code=status.HTTP_404_NOT_FOUND)
    await verify_subject_access(user, alert.user_id, "sos_alerts", db)
    roles = await get_user_roles(user.id, db)
    msg_obj = alert.message if isinstance(alert.message, dict) else {}
    target_caretakers = msg_obj.get("target_caretaker_ids") or []
    if "admin" not in roles and "caregiver" in roles and target_caretakers and user.id not in target_caretakers:
        raise AppException(
            code="forbidden_scope",
            message="This alert is assigned to a different caretaker.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    alert.status = "acknowledged" if req.action == "acknowledge" else "snoozed"
    alert.acknowledged_at = datetime.now(timezone.utc)
    await db.commit()
    return {"data": {"message": f"Alert {alert.status}."}}


@router.post("/alerts/{id}/suggestion", status_code=status.HTTP_201_CREATED)
async def send_alert_suggestion(
    id: str,
    req: AlertSuggestionRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    roles = await get_user_roles(user.id, db)
    is_admin = "admin" in roles
    is_caregiver = "caregiver" in roles
    if not is_caregiver and not is_admin:
        raise AppException(
            code="forbidden_caretaker_only",
            message="Only assigned caretakers can send health suggestions on candidate alerts.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    res = await db.execute(select(Alert).where(Alert.id == id))
    alert = res.scalar_one_or_none()
    if not alert:
        raise AppException(code="alert_not_found", message="Alert not found.", status_code=status.HTTP_404_NOT_FOUND)

    # Ensure caretaker is actively linked to this candidate (with sos_alerts permission)
    await verify_subject_access(user, alert.user_id, "sos_alerts", db)

    msg_obj = dict(alert.message) if isinstance(alert.message, dict) else {"en": str(alert.message), "ta": str(alert.message)}
    target_caretakers = msg_obj.get("target_caretaker_ids") or []
    if not is_admin and target_caretakers and user.id not in target_caretakers:
        raise AppException(
            code="forbidden_scope",
            message="You are not the assigned caretaker for this alert.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    ct_prof_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == user.id))
    caretaker_name = ct_prof_res.scalar_one_or_none() or "Caretaker"

    cand_prof_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == alert.user_id))
    candidate_name = cand_prof_res.scalar_one_or_none() or "Candidate"

    suggestion_text = req.message.strip()
    now = datetime.now(timezone.utc)
    suggestion_entry = {
        "id": str(uuid.uuid4()),
        "caretaker_id": user.id,
        "caretaker_name": caretaker_name,
        "candidate_id": alert.user_id,
        "suggestion": suggestion_text,
        "created_at": now.isoformat(),
    }

    existing_suggestions = list(msg_obj.get("suggestions") or [])
    existing_suggestions.append(suggestion_entry)
    msg_obj["suggestions"] = existing_suggestions
    alert.message = msg_obj
    flag_modified(alert, "message")

    issue_summary = msg_obj.get("en") or msg_obj.get("ta") or "Health Alert"

    # Deliver notification ONLY to the alerted candidate (strict candidate isolation)
    db.add(Notification(
        user_id=alert.user_id,
        type="caregiver_suggestion",
        payload={
            "alert_id": alert.id,
            "candidate_id": alert.user_id,
            "candidate_name": candidate_name,
            "caretaker_id": user.id,
            "caretaker_name": caretaker_name,
            "severity": alert.severity,
            "issue_summary": issue_summary,
            "message": suggestion_text,
            "kind": "caretaker_suggestion",
        },
    ))

    db.add(AuditLog(
        actor_id=user.id,
        subject_id=alert.user_id,
        action="caretaker_health_suggestion",
        detail={
            "alert_id": alert.id,
            "suggestion_id": suggestion_entry["id"],
            "candidate_id": alert.user_id,
        },
    ))

    await db.commit()
    return {
        "data": {
            "alert_id": alert.id,
            "candidate_id": alert.user_id,
            "candidate_name": candidate_name,
            "suggestion": suggestion_entry,
        }
    }


@router.delete("/alerts/{id}", status_code=status.HTTP_200_OK)
async def delete_alert(
    id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    res = await db.execute(select(Alert).where(Alert.id == id))
    alert = res.scalar_one_or_none()
    if not alert:
        raise AppException(code="alert_not_found", message="Alert not found.", status_code=status.HTTP_404_NOT_FOUND)

    await verify_subject_access(user, alert.user_id, "sos_alerts", db)
    roles = await get_user_roles(user.id, db)
    msg_obj = alert.message if isinstance(alert.message, dict) else {}
    target_caretakers = msg_obj.get("target_caretaker_ids") or []
    if "admin" not in roles and "caregiver" in roles and target_caretakers and user.id not in target_caretakers:
        raise AppException(
            code="forbidden_scope",
            message="This alert is assigned to a different caretaker.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    # Delete linked notifications for this alert (strictly scoped)
    notif_res = await db.execute(select(Notification))
    for n in notif_res.scalars().all():
        if isinstance(n.payload, dict) and n.payload.get("alert_id") == alert.id:
            if "admin" in roles or n.user_id == user.id or n.user_id == alert.user_id:
                await db.delete(n)

    subject_id = alert.user_id
    await db.delete(alert)
    db.add(AuditLog(
        actor_id=user.id,
        subject_id=subject_id,
        action="delete_alert",
        detail={"deleted_alert_id": id},
    ))
    await db.commit()
    return {"data": {"deleted_id": id, "message": "Alert deleted successfully."}}

@router.get("/rules")
async def list_rules(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(ReferenceRule).where(ReferenceRule.active == True))
    rules = res.scalars().all()
    return {
        "data": [
            {
                "id": r.id,
                "metric_code": r.metric_code,
                "version": r.version,
                "definition": r.definition,
                "approved_by": r.approved_by,
                "approved_at": r.approved_at.isoformat() if r.approved_at else None
            }
            for r in rules
        ]
    }

