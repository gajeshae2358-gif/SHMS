import secrets
import uuid
from datetime import datetime, timezone, date, timedelta
from typing import Optional, List
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, or_, and_, desc
from src.core.database import get_db
from src.core.dependencies import get_current_user, get_user_roles
from src.core.models import FamilyInvitation, FamilyLink, LinkPermission, UserProfile, HealthReading, UserRole, User
from src.core.exceptions import AppException
from src.core.security import hash_token
from src.modules.family.schemas import InviteRequest, PermissionsBatchRequest
from src.modules.health.service import HealthService

router = APIRouter(prefix="/family", tags=["Family & Caregivers"])

ALLOWED_INVITE_ROLES = {"caregiver", "family_member"}
INVITE_TTL_DAYS = 7


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.post("/invitations", status_code=status.HTTP_201_CREATED)
async def invite_member(req: InviteRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if req.role not in ALLOWED_INVITE_ROLES:
        raise AppException(
            code="invalid_invite_role",
            message=f"Invitations only allow roles: {', '.join(sorted(ALLOWED_INVITE_ROLES))}.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    token = f"inv-{secrets.token_urlsafe(24)}"
    invitation = FamilyInvitation(
        owner_id=user.id,
        token_hash=hash_token(token),
        contact=req.contact.strip(),
        role=req.role,
        permissions=req.permissions or ["vitals"],
        expires_at=datetime.now(timezone.utc) + timedelta(days=INVITE_TTL_DAYS),
    )
    db.add(invitation)
    await db.commit()
    return {
        "data": {
            "invitation_token": token,
            "invite_url": f"/family/accept?token={token}",
            "expires_at": invitation.expires_at.isoformat(),
            "message": "Invitation created. Share the link with your family member or caregiver."
        }
    }

@router.post("/invitations/{token}/accept")
async def accept_invitation(token: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    inv_res = await db.execute(
        select(FamilyInvitation).where(FamilyInvitation.token_hash == hash_token(token))
    )
    inv = inv_res.scalar_one_or_none()
    if not inv or inv.accepted_at is not None:
        raise AppException(code="invalid_invitation", message="Invitation token is invalid or already used.", status_code=status.HTTP_400_BAD_REQUEST)

    now = datetime.now(timezone.utc)
    if _ensure_utc(inv.expires_at) < now:
        raise AppException(code="invitation_expired", message="Invitation token has expired.", status_code=status.HTTP_410_GONE)

    if inv.owner_id == user.id:
        raise AppException(code="self_link_prohibited", message="You cannot link to your own account.", status_code=status.HTTP_400_BAD_REQUEST)

    if inv.role not in ALLOWED_INVITE_ROLES:
        raise AppException(code="invalid_invite_role", message="Invitation role is not permitted.", status_code=status.HTTP_400_BAD_REQUEST)

    # Check if link already exists
    res = await db.execute(select(FamilyLink).where(FamilyLink.owner_id == inv.owner_id, FamilyLink.member_id == user.id))
    existing = res.scalar_one_or_none()
    if existing:
        existing.status = "active"
        existing.member_role = inv.role
        link = existing
    else:
        link = FamilyLink(
            owner_id=inv.owner_id,
            member_id=user.id,
            member_role=inv.role,
            status="active"
        )
        db.add(link)
        await db.flush()

        for cat in (inv.permissions or []):
            perm = LinkPermission(link_id=link.id, category=cat, allowed=True)
            db.add(perm)

    # Ensure member has the invited role assigned (strictly caregiver or family_member)
    role_res = await db.execute(select(UserRole).where(UserRole.user_id == user.id, UserRole.role == inv.role))
    if not role_res.scalar_one_or_none():
        db.add(UserRole(user_id=user.id, role=inv.role))

    inv.accepted_at = now
    inv.accepted_by = user.id
    await db.commit()
    return {"data": {"link_id": link.id, "status": "active", "message": "Successfully linked."}}

@router.get("/links")
async def list_links(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    # Find links where user is either owner or member
    q = select(FamilyLink).where(or_(FamilyLink.owner_id == user.id, FamilyLink.member_id == user.id), FamilyLink.status == "active")
    res = await db.execute(q)
    links = res.scalars().all()

    result = []
    for l in links:
        other_user_id = l.member_id if l.owner_id == user.id else l.owner_id
        prof_res = await db.execute(select(UserProfile).where(UserProfile.user_id == other_user_id))
        prof = prof_res.scalar_one_or_none()
        
        # Load permissions
        p_res = await db.execute(select(LinkPermission).where(LinkPermission.link_id == l.id))
        perms = {p.category: p.allowed for p in p_res.scalars().all()}

        result.append({
            "id": l.id,
            "owner_id": l.owner_id,
            "member_id": l.member_id,
            "is_owner": (l.owner_id == user.id),
            "other_user_name": prof.full_name if prof else "Family Member",
            "member_role": l.member_role,
            "status": l.status,
            "permissions": perms
        })
    return {"data": result}

@router.delete("/links/{id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_link(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(FamilyLink).where(FamilyLink.id == id, or_(FamilyLink.owner_id == user.id, FamilyLink.member_id == user.id)))
    link = res.scalar_one_or_none()
    if not link:
        raise AppException(code="link_not_found", message="Link not found.", status_code=status.HTTP_404_NOT_FOUND)
    link.status = "revoked"
    await db.commit()
    return None

@router.put("/links/{id}/permissions")
async def update_permissions(id: str, req: PermissionsBatchRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(FamilyLink).where(FamilyLink.id == id, FamilyLink.owner_id == user.id))
    link = res.scalar_one_or_none()
    if not link:
        raise AppException(code="forbidden", message="Only the data owner can modify permissions.", status_code=status.HTTP_403_FORBIDDEN)

    for p in req.permissions:
        perm_res = await db.execute(select(LinkPermission).where(LinkPermission.link_id == link.id, LinkPermission.category == p.category))
        perm = perm_res.scalar_one_or_none()
        if perm:
            perm.allowed = p.allowed
            perm.updated_at = datetime.now(timezone.utc)
        else:
            db.add(LinkPermission(link_id=link.id, category=p.category, allowed=p.allowed))
    await db.commit()
    return {"data": {"message": "Permissions updated with immediate effect."}}

@router.get("/patients/search")
async def search_patients(
    q: str = Query("", max_length=100),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    roles = await get_user_roles(user.id, db)
    is_admin = "admin" in roles
    is_caregiver = "caregiver" in roles
    if not is_admin and not is_caregiver:
        raise AppException(
            code="forbidden",
            message="Only administrators and caretakers can search patients.",
            status_code=status.HTTP_403_FORBIDDEN
        )

    term = q.strip().lower()
    if is_admin:
        stmt = (
            select(User, UserProfile)
            .join(UserRole, UserRole.user_id == User.id)
            .outerjoin(UserProfile, UserProfile.user_id == User.id)
            .where(User.deleted_at.is_(None), UserRole.role == "primary_user")
            .order_by(UserProfile.full_name)
        )
    else:
        stmt = (
            select(User, UserProfile)
            .join(FamilyLink, FamilyLink.owner_id == User.id)
            .outerjoin(UserProfile, UserProfile.user_id == User.id)
            .where(
                User.deleted_at.is_(None),
                FamilyLink.member_id == user.id,
                FamilyLink.status == "active"
            )
            .order_by(UserProfile.full_name)
        )

    res = await db.execute(stmt)
    rows = res.all()

    results = []
    seen = set()
    today = date.today()
    for u, prof in rows:
        if u.id in seen:
            continue
        seen.add(u.id)
        name = prof.full_name if prof else (u.email or "Candidate")
        email = u.email or ""
        if term and term not in name.lower() and term not in email.lower():
            continue

        age = None
        if prof and prof.date_of_birth:
            age = today.year - prof.date_of_birth.year - (
                (today.month, today.day) < (prof.date_of_birth.month, prof.date_of_birth.day)
            )
        conditions = prof.declared_context.get("conditions", []) if prof and prof.declared_context else []

        results.append({
            "id": u.id,
            "full_name": name,
            "email": u.email,
            "age": age,
            "sex": prof.sex if prof else None,
            "condition": conditions[0] if conditions else "Routine Health Monitoring",
            "status": u.status,
        })

    return {"data": results}


@router.get("/overview")
async def get_family_overview(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    roles = await get_user_roles(user.id, db)
    cards = []

    if "admin" in roles:
        stmt = (
            select(User, UserProfile)
            .join(UserRole, UserRole.user_id == User.id)
            .outerjoin(UserProfile, UserProfile.user_id == User.id)
            .where(User.deleted_at.is_(None), UserRole.role == "primary_user")
            .order_by(User.created_at)
        )
        res = await db.execute(stmt)
        targets = [(u.id, prof, "candidate") for u, prof in res.all()]
    else:
        q = select(FamilyLink).where(FamilyLink.member_id == user.id, FamilyLink.status == "active")
        res = await db.execute(q)
        links = res.scalars().all()
        targets = []
        for l in links:
            prof_res = await db.execute(select(UserProfile).where(UserProfile.user_id == l.owner_id))
            targets.append((l.owner_id, prof_res.scalar_one_or_none(), l.member_role))

    for subject_id, prof, rel in targets:
        hr_res = await db.execute(select(HealthReading).where(HealthReading.user_id == subject_id, HealthReading.metric_code == "heart_rate").order_by(desc(HealthReading.measured_at)).limit(1))
        hr = hr_res.scalar_one_or_none()

        bp_res = await db.execute(select(HealthReading).where(HealthReading.user_id == subject_id, HealthReading.metric_code == "bp").order_by(desc(HealthReading.measured_at)).limit(1))
        bp = bp_res.scalar_one_or_none()

        p_res = await db.execute(select(LinkPermission).join(FamilyLink, LinkPermission.link_id == FamilyLink.id).where(FamilyLink.owner_id == subject_id, FamilyLink.member_id == user.id))
        perms = {p.category: p.allowed for p in p_res.scalars().all()} if "admin" not in roles else {"vitals": True, "medication": True, "reports": True, "sos_alerts": True, "ai_summary": True, "nutrition": True}

        conditions = prof.declared_context.get("conditions", []) if prof and prof.declared_context else []
        age = None
        if prof and prof.date_of_birth:
            today = date.today()
            age = today.year - prof.date_of_birth.year - ((today.month, today.day) < (prof.date_of_birth.month, prof.date_of_birth.day))

        cards.append({
            "subject_id": subject_id,
            "full_name": prof.full_name if prof else "Candidate",
            "age": age,
            "sex": prof.sex if prof else None,
            "condition": conditions[0] if conditions else "Routine Health Monitoring",
            "relationship": rel,
            "latest_heart_rate": hr.value_num if hr else None,
            "latest_bp": f"{bp.value_json['systolic']}/{bp.value_json['diastolic']}" if bp and bp.value_json else None,
            "last_active": hr.measured_at.isoformat() if hr else None,
            "status": "normal",
            "permissions": perms,
        })
    return {"data": cards}

