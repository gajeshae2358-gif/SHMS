import uuid
from datetime import datetime, timezone, timedelta, date
from typing import Optional, List
from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, or_, desc, delete, update
from src.core.database import get_db
from src.core.dependencies import require_admin
from src.core.models import (
    User, UserProfile, UserRole, UserSetting, Consent,
    FamilyLink, LinkPermission, EmergencyContact, HealthReading,
    Alert, Notification, AuditLog, AiConversation, AiMessage
)
from src.core.security import hash_password
from src.core.exceptions import AppException

router = APIRouter(prefix="/admin", tags=["Admin Management"])


class AddCandidateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    contact: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    age: Optional[int] = Field(None, ge=1, le=120)
    sex: Optional[str] = "unspecified"
    condition: Optional[str] = "Routine Health Monitoring"
    caretaker_ids: Optional[List[str]] = []
    language: str = "en"


class AddCaretakerRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    contact: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    candidate_ids: Optional[List[str]] = []
    language: str = "en"


class AlertCaretakerRequest(BaseModel):
    candidate_id: str
    caretaker_id: Optional[str] = None
    severity: str = "at_risk"  # critical, at_risk, attention
    message: str = Field(..., min_length=2, max_length=500)
    also_alert_candidate: bool = False


CARETAKER_PERMISSION_CATEGORIES = (
    "vitals",
    "medication",
    "nutrition",
    "reports",
    "sos_alerts",
    "ai_summary",
)


async def _ensure_caretaker_link_and_permissions(
    db: AsyncSession,
    candidate_id: str,
    caretaker_id: str,
) -> None:
    link_res = await db.execute(
        select(FamilyLink).where(FamilyLink.owner_id == candidate_id, FamilyLink.member_id == caretaker_id)
    )
    link = link_res.scalar_one_or_none()
    if not link:
        link = FamilyLink(
            owner_id=candidate_id,
            member_id=caretaker_id,
            member_role="caregiver",
            status="active",
        )
        db.add(link)
        await db.flush()
        for cat in CARETAKER_PERMISSION_CATEGORIES:
            db.add(LinkPermission(link_id=link.id, category=cat, allowed=True))
        return

    if link.status != "active" or link.member_role != "caregiver":
        link.status = "active"
        link.member_role = "caregiver"
        await db.flush()

    # Preserve existing category exclusions (e.g. nutrition) while ensuring sos_alerts access
    sos_perm = (
        await db.execute(
            select(LinkPermission).where(
                LinkPermission.link_id == link.id,
                LinkPermission.category == "sos_alerts",
            )
        )
    ).scalar_one_or_none()
    if not sos_perm:
        db.add(LinkPermission(link_id=link.id, category="sos_alerts", allowed=True))
    elif not sos_perm.allowed:
        sos_perm.allowed = True


@router.get("/users")
async def list_directory_users(
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db)
):
    res = await db.execute(
        select(User).where(User.deleted_at.is_(None)).order_by(User.created_at)
    )
    users = res.scalars().all()

    items = []
    for u in users:
        prof_res = await db.execute(select(UserProfile).where(UserProfile.user_id == u.id))
        prof = prof_res.scalar_one_or_none()

        role_res = await db.execute(select(UserRole.role).where(UserRole.user_id == u.id))
        role = role_res.scalar_one_or_none() or "primary_user"

        # Assigned caretakers if candidate
        links_res = await db.execute(
            select(FamilyLink).where(
                FamilyLink.owner_id == u.id,
                FamilyLink.member_role == "caregiver",
                FamilyLink.status == "active"
            )
        )
        caretakers = []
        for l in links_res.scalars().all():
            if l.member_id:
                cp_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == l.member_id))
                cname = cp_res.scalar_one_or_none() or "Caretaker"
                caretakers.append({"id": l.member_id, "name": cname})

        age = None
        if prof and prof.date_of_birth:
            today = date.today()
            age = today.year - prof.date_of_birth.year - (
                (today.month, today.day) < (prof.date_of_birth.month, prof.date_of_birth.day)
            )

        conditions = []
        if prof and prof.declared_context:
            conditions = prof.declared_context.get("conditions", [])

        items.append({
            "id": u.id,
            "email": u.email,
            "phone": u.phone_e164,
            "full_name": prof.full_name if prof else (u.email or "User"),
            "role": role,
            "status": u.status,
            "age": age,
            "sex": prof.sex if prof else None,
            "condition": conditions[0] if conditions else "Routine Health Monitoring",
            "caretakers": caretakers,
            "created_at": u.created_at.isoformat() if u.created_at else None,
        })

    return {"data": items}


@router.get("/caretakers")
async def list_caretakers(
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db)
):
    q = (
        select(User, UserProfile)
        .join(UserRole, UserRole.user_id == User.id)
        .outerjoin(UserProfile, UserProfile.user_id == User.id)
        .where(User.deleted_at.is_(None), UserRole.role == "caregiver")
        .order_by(User.created_at)
    )
    res = await db.execute(q)
    caretakers = [
        {
            "id": u.id,
            "email": u.email,
            "phone": u.phone_e164,
            "full_name": prof.full_name if prof else "Caretaker",
        }
        for u, prof in res.all()
    ]
    return {"data": caretakers}


@router.post("/caretakers", status_code=status.HTTP_201_CREATED)
async def add_caretaker(
    req: AddCaretakerRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db)
):
    contact = req.contact.strip()
    is_email = "@" in contact
    normalized_email = contact.lower() if is_email else None
    phone = None if is_email else contact

    existing_res = await db.execute(
        select(User).where(
            or_(
                User.email == normalized_email if normalized_email else False,
                User.phone_e164 == phone if phone else False
            )
        )
    )
    if existing_res.scalar_one_or_none():
        raise AppException(
            code="user_exists",
            message="A user with this email or contact already exists.",
            status_code=status.HTTP_409_CONFLICT
        )

    caretaker_id = f"usr-ct-{uuid.uuid4().hex[:8]}"
    user = User(
        id=caretaker_id,
        email=normalized_email,
        phone_e164=phone,
        password_hash=hash_password(req.password),
        status="active",
    )
    db.add(user)
    await db.flush()

    db.add(UserProfile(
        user_id=caretaker_id,
        full_name=req.full_name.strip(),
        sex="unspecified",
        declared_context={"conditions": [], "allergies": []},
    ))
    db.add(UserRole(user_id=caretaker_id, role="caregiver"))
    db.add(UserSetting(user_id=caretaker_id, language=req.language or "en", theme="dark"))
    db.add(Consent(user_id=caretaker_id, purpose="health_data", granted=True))

    assigned_candidates = []
    for cand_id in (req.candidate_ids or []):
        cand_res = await db.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .where(User.id == cand_id, User.deleted_at.is_(None), UserRole.role == "primary_user")
        )
        if not cand_res.scalar_one_or_none():
            continue
        await _ensure_caretaker_link_and_permissions(db, cand_id, caretaker_id)
        cp_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == cand_id))
        assigned_candidates.append({"id": cand_id, "name": cp_res.scalar_one_or_none() or "Candidate"})

    db.add(AuditLog(
        actor_id=admin.id,
        subject_id=caretaker_id,
        action="admin_add_caretaker",
        detail={
            "full_name": req.full_name.strip(),
            "contact": contact,
            "candidate_ids": [c["id"] for c in assigned_candidates],
        },
    ))

    await db.commit()
    return {
        "data": {
            "id": caretaker_id,
            "full_name": req.full_name.strip(),
            "email": normalized_email,
            "phone": phone,
            "role": "caregiver",
            "candidates": assigned_candidates,
        }
    }


@router.post("/candidates", status_code=status.HTTP_201_CREATED)
async def add_candidate(
    req: AddCandidateRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db)
):
    contact = req.contact.strip()
    is_email = "@" in contact
    normalized_email = contact.lower() if is_email else None
    phone = None if is_email else contact

    existing_res = await db.execute(
        select(User).where(
            or_(
                User.email == normalized_email if normalized_email else False,
                User.phone_e164 == phone if phone else False
            )
        )
    )
    if existing_res.scalar_one_or_none():
        raise AppException(
            code="user_exists",
            message="A user with this email or contact already exists.",
            status_code=status.HTTP_409_CONFLICT
        )

    candidate_id = f"usr-cand-{uuid.uuid4().hex[:8]}"
    user = User(
        id=candidate_id,
        email=normalized_email,
        phone_e164=phone,
        password_hash=hash_password(req.password),
        status="active",
    )
    db.add(user)
    await db.flush()

    dob = None
    if req.age:
        today = date.today()
        dob = date(max(1900, today.year - req.age), 1, 1)

    profile = UserProfile(
        user_id=candidate_id,
        full_name=req.full_name.strip(),
        date_of_birth=dob,
        sex=req.sex or "unspecified",
        declared_context={"conditions": [req.condition] if req.condition else [], "allergies": []},
    )
    db.add(profile)
    db.add(UserRole(user_id=candidate_id, role="primary_user"))
    db.add(UserSetting(user_id=candidate_id, language=req.language or "en", theme="dark"))
    db.add(Consent(user_id=candidate_id, purpose="health_data", granted=True))

    assigned_caretakers = []
    priority = 1
    for cid in (req.caretaker_ids or []):
        c_res = await db.execute(select(User).where(User.id == cid, User.deleted_at.is_(None)))
        caretaker = c_res.scalar_one_or_none()
        if not caretaker:
            continue
        cp_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == cid))
        cname = cp_res.scalar_one_or_none() or "Caretaker"

        link = FamilyLink(
            owner_id=candidate_id,
            member_id=cid,
            member_role="caregiver",
            status="active",
        )
        db.add(link)
        await db.flush()
        for cat in ["vitals", "medication", "nutrition", "reports", "sos_alerts", "ai_summary"]:
            db.add(LinkPermission(link_id=link.id, category=cat, allowed=True))

        db.add(EmergencyContact(
            user_id=candidate_id,
            name=cname,
            phone_e164=caretaker.phone_e164 or "+919876500001",
            contact_relationship="Caretaker",
            priority=priority,
            linked_user_id=cid,
        ))
        priority += 1
        assigned_caretakers.append({"id": cid, "name": cname})

    # Seed baseline vitals so the new candidate's dashboard & AI context work immediately
    now = datetime.now(timezone.utc)
    baseline_readings = [
        ("heart_rate", 74.0, None, "bpm"),
        ("spo2", 98.0, None, "percent"),
        ("bp", None, {"systolic": 120, "diastolic": 80}, "mmHg"),
        ("body_temp", 36.6, None, "celsius"),
        ("glucose", 104.0, None, "mg_dl"),
        ("respiratory_rate", 16.0, None, "breaths_min"),
    ]
    for metric_code, v_num, v_json, unit in baseline_readings:
        db.add(HealthReading(
            user_id=candidate_id,
            metric_code=metric_code,
            measured_at=now - timedelta(minutes=10),
            value_num=v_num,
            value_json=v_json,
            unit=unit,
            source_type="manual",
            entered_by=admin.id,
        ))

    db.add(AuditLog(
        actor_id=admin.id,
        subject_id=candidate_id,
        action="admin_add_candidate",
        detail={
            "full_name": req.full_name.strip(),
            "contact": contact,
            "caretaker_ids": [c["id"] for c in assigned_caretakers],
        },
    ))

    await db.commit()
    return {
        "data": {
            "id": candidate_id,
            "full_name": req.full_name.strip(),
            "email": normalized_email,
            "phone": phone,
            "role": "primary_user",
            "caretakers": assigned_caretakers,
        }
    }


@router.post("/alerts/caretaker", status_code=status.HTTP_201_CREATED)
async def alert_caretaker_for_candidate(
    req: AlertCaretakerRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db)
):
    cand_res = await db.execute(select(User).where(User.id == req.candidate_id, User.deleted_at.is_(None)))
    candidate = cand_res.scalar_one_or_none()
    if not candidate:
        raise AppException(code="candidate_not_found", message="Candidate not found.", status_code=status.HTTP_404_NOT_FOUND)

    prof_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == req.candidate_id))
    candidate_name = prof_res.scalar_one_or_none() or "Candidate"

    severity = req.severity if req.severity in ("critical", "at_risk", "attention") else "at_risk"
    alert_msg = f"[{candidate_name}] {req.message.strip()}"

    target_caretaker_ids: List[str] = []
    if req.caretaker_id:
        ct_role_res = await db.execute(
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .where(
                User.id == req.caretaker_id,
                User.deleted_at.is_(None),
                UserRole.role == "caregiver",
            )
        )
        if not ct_role_res.scalar_one_or_none():
            raise AppException(code="caretaker_not_found", message="Caretaker not found.", status_code=status.HTTP_404_NOT_FOUND)
        target_caretaker_ids.append(req.caretaker_id)
        await _ensure_caretaker_link_and_permissions(db, req.candidate_id, req.caretaker_id)
    else:
        links_res = await db.execute(
            select(FamilyLink.member_id).where(
                FamilyLink.owner_id == req.candidate_id,
                FamilyLink.member_role == "caregiver",
                FamilyLink.status == "active",
            )
        )
        target_caretaker_ids = [cid for cid in links_res.scalars().all() if cid]
        if not target_caretaker_ids:
            raise AppException(
                code="no_assigned_caretaker",
                message="No caretakers are assigned to this candidate. Please select a caretaker.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        for cid in target_caretaker_ids:
            await _ensure_caretaker_link_and_permissions(db, req.candidate_id, cid)

    alert = Alert(
        user_id=req.candidate_id,
        severity=severity,
        message={
            "en": alert_msg,
            "ta": alert_msg,
            "target_caretaker_ids": target_caretaker_ids,
            "dispatched_by": admin.id,
            "suggestions": [],
        },
        status="open",
    )
    db.add(alert)
    await db.flush()

    notified = []
    for cid in target_caretaker_ids:
        cp_res = await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == cid))
        cname = cp_res.scalar_one_or_none() or "Caretaker"
        db.add(Notification(
            user_id=cid,
            type="alert",
            payload={
                "alert_id": alert.id,
                "candidate_id": req.candidate_id,
                "candidate_name": candidate_name,
                "severity": severity,
                "message": req.message.strip(),
                "dispatched_by": admin.id,
            },
        ))
        notified.append({"id": cid, "name": cname})

    if req.also_alert_candidate:
        db.add(Notification(
            user_id=req.candidate_id,
            type="alert",
            payload={
                "alert_id": alert.id,
                "candidate_id": req.candidate_id,
                "candidate_name": candidate_name,
                "severity": severity,
                "message": req.message.strip(),
                "dispatched_by": admin.id,
                "kind": "admin_alert",
            },
        ))

    db.add(AuditLog(
        actor_id=admin.id,
        subject_id=req.candidate_id,
        action="admin_alert_caretaker",
        detail={
            "alert_id": alert.id,
            "severity": severity,
            "message": req.message.strip(),
            "caretakers": [n["id"] for n in notified],
            "also_alerted_candidate": req.also_alert_candidate,
        },
    ))

    await db.commit()
    return {
        "data": {
            "alert_id": alert.id,
            "candidate_id": req.candidate_id,
            "candidate_name": candidate_name,
            "severity": severity,
            "notified_caretakers": notified,
            "also_alerted_candidate": req.also_alert_candidate,
        }
    }


@router.delete("/candidates/{candidate_id}", status_code=status.HTTP_200_OK)
async def delete_candidate(
    candidate_id: str,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db)
):
    if candidate_id == admin.id:
        raise AppException(code="cannot_delete_self", message="Cannot delete the active admin account.", status_code=status.HTTP_400_BAD_REQUEST)

    u_res = await db.execute(select(User).where(User.id == candidate_id, User.deleted_at.is_(None)))
    cand = u_res.scalar_one_or_none()
    if not cand:
        raise AppException(code="candidate_not_found", message="Candidate not found.", status_code=status.HTTP_404_NOT_FOUND)

    role_res = await db.execute(select(UserRole.role).where(UserRole.user_id == candidate_id))
    roles = role_res.scalars().all()
    if "admin" in roles or "caregiver" in roles:
        raise AppException(code="forbidden_delete_role", message="Only candidate accounts can be deleted from this action.", status_code=status.HTTP_400_BAD_REQUEST)

    # Remove notifications sent to caretakers/candidate referencing this candidate
    all_notifs_res = await db.execute(select(Notification))
    for n in all_notifs_res.scalars().all():
        if n.user_id == candidate_id or (isinstance(n.payload, dict) and n.payload.get("candidate_id") == candidate_id):
            await db.delete(n)

    # Clean up links, alerts, contacts, readings, and user record
    links_res = await db.execute(select(FamilyLink).where(or_(FamilyLink.owner_id == candidate_id, FamilyLink.member_id == candidate_id)))
    for lnk in links_res.scalars().all():
        await db.execute(delete(LinkPermission).where(LinkPermission.link_id == lnk.id))
        await db.delete(lnk)

    await db.execute(delete(Alert).where(Alert.user_id == candidate_id))
    await db.execute(delete(EmergencyContact).where(EmergencyContact.user_id == candidate_id))
    await db.execute(delete(HealthReading).where(HealthReading.user_id == candidate_id))
    await db.execute(
        update(AuditLog)
        .where(AuditLog.subject_id == candidate_id)
        .values(subject_id=None)
    )
    await db.execute(
        update(AuditLog)
        .where(AuditLog.actor_id == candidate_id)
        .values(actor_id=None)
    )
    conv_ids = (
        await db.execute(
            select(AiConversation.id).where(
                or_(AiConversation.user_id == candidate_id, AiConversation.subject_user_id == candidate_id)
            )
        )
    ).scalars().all()
    if conv_ids:
        await db.execute(delete(AiMessage).where(AiMessage.conversation_id.in_(conv_ids)))
        await db.execute(delete(AiConversation).where(AiConversation.id.in_(conv_ids)))
    await db.delete(cand)

    db.add(AuditLog(
        actor_id=admin.id,
        subject_id=None,
        action="admin_delete_candidate",
        detail={"deleted_candidate_id": candidate_id},
    ))
    await db.commit()
    return {"data": {"deleted_id": candidate_id, "message": "Candidate deleted successfully."}}


@router.get("/audit-logs")
async def list_audit_logs(
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db)
):
    res = await db.execute(select(AuditLog).order_by(desc(AuditLog.id)).limit(50))
    logs = res.scalars().all()
    return {
        "data": [
            {
                "id": log.id,
                "actor_id": log.actor_id,
                "subject_id": log.subject_id,
                "action": log.action,
                "detail": log.detail,
                "at": log.at.isoformat() if log.at else None,
            }
            for log in logs
        ]
    }
