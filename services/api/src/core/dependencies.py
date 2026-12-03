from datetime import datetime, timezone
from typing import Optional, List
from fastapi import Depends, Header, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from src.core.database import get_db
from src.core.security import decode_token
from src.core.exceptions import AppException
from src.core.models import User, UserRole, FamilyLink, LinkPermission, Session

async def get_current_user(
    authorization: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db)
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise AppException(
            code="unauthorized",
            message="Missing or invalid authentication token.",
            status_code=status.HTTP_401_UNAUTHORIZED
        )
    token = authorization.split(" ")[1]
    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        raise AppException(
            code="token_invalid",
            message="Token is expired or invalid.",
            status_code=status.HTTP_401_UNAUTHORIZED
        )
    user_id = payload.get("sub")
    if not user_id:
        raise AppException(
            code="token_invalid",
            message="Token subject missing.",
            status_code=status.HTTP_401_UNAUTHORIZED
        )

    session_id = payload.get("sid")
    if session_id:
        sess_res = await db.execute(select(Session).where(Session.id == session_id, Session.user_id == user_id))
        sess = sess_res.scalar_one_or_none()
        now = datetime.now(timezone.utc)
        expires_at = sess.expires_at if (sess and sess.expires_at.tzinfo) else (sess.expires_at.replace(tzinfo=timezone.utc) if sess else None)
        if not sess or sess.revoked_at is not None or (expires_at and expires_at < now):
            raise AppException(
                code="session_revoked",
                message="Session has been logged out or expired. Please sign in again.",
                status_code=status.HTTP_401_UNAUTHORIZED
            )
    
    result = await db.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))
    user = result.scalar_one_or_none()
    if not user:
        raise AppException(
            code="user_not_found",
            message="User account does not exist or has been deleted.",
            status_code=status.HTTP_401_UNAUTHORIZED
        )
    if user.status == "locked":
        raise AppException(
            code="account_locked",
            message="Account is temporarily locked due to failed login attempts.",
            status_code=status.HTTP_423_LOCKED
        )
    return user

async def get_user_roles(user_id: str, db: AsyncSession) -> List[str]:
    res = await db.execute(select(UserRole.role).where(UserRole.user_id == user_id))
    return list(res.scalars().all())

async def require_admin(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
) -> User:
    roles = await get_user_roles(user.id, db)
    if "admin" not in roles:
        raise AppException(
            code="forbidden_admin_only",
            message="Administrator privileges are required for this action.",
            status_code=status.HTTP_403_FORBIDDEN
        )
    return user

async def verify_subject_access(
    user: User,
    subject_id: Optional[str],
    category: str,
    db: AsyncSession
) -> str:
    """
    Returns effective subject_id.
    If subject_id is None or matches user.id, access is self-owned.
    Admins may inspect any subject's authorized records.
    If subject_id != user.id, verifies active caregiver/family link and specific category permission.
    """
    if not subject_id or subject_id == user.id:
        return user.id

    roles = await get_user_roles(user.id, db)
    if "admin" in roles:
        return subject_id

    # Check family link where owner_id is the subject and member_id is the current user
    q = (
        select(LinkPermission.allowed)
        .join(FamilyLink, LinkPermission.link_id == FamilyLink.id)
        .where(
            FamilyLink.owner_id == subject_id,
            FamilyLink.member_id == user.id,
            FamilyLink.status == "active",
            LinkPermission.category == category
        )
    )
    res = await db.execute(q)
    allowed = res.scalar_one_or_none()
    if not allowed:
        raise AppException(
            code="forbidden_scope",
            message=f"Access denied: Not authorized to view '{category}' for subject {subject_id}.",
            status_code=status.HTTP_403_FORBIDDEN
        )
    return subject_id

