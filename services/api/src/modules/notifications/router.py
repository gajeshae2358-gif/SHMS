from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, update
from src.core.database import get_db
from src.core.dependencies import get_current_user
from src.core.models import Notification, AppInstallation, User
from src.core.exceptions import AppException

router = APIRouter(prefix="/notifications", tags=["Notifications"])

class PushTokenRequest(BaseModel):
    platform: str # android, ios, web
    push_token: str

class NotificationPreferencesRequest(BaseModel):
    quiet_hours: Optional[Dict[str, str]] = None
    channels: Optional[Dict[str, bool]] = None

@router.get("")
async def list_notifications(
    unread_only: bool = Query(False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    q = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        q = q.where(Notification.read_at.is_(None))
    q = q.order_by(desc(Notification.created_at)).limit(30)
    res = await db.execute(q)
    notifs = res.scalars().all()
    return {
        "data": [
            {
                "id": n.id,
                "type": n.type,
                "payload": n.payload,
                "created_at": n.created_at.isoformat(),
                "read_at": n.read_at.isoformat() if n.read_at else None
            }
            for n in notifs
        ]
    }

@router.post("/{id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_read(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Notification).where(Notification.id == id, Notification.user_id == user.id))
    n = res.scalar_one_or_none()
    if n:
        n.read_at = datetime.now(timezone.utc)
        await db.commit()
    return None

@router.post("/read-all", status_code=status.HTTP_204_NO_CONTENT)
async def mark_all_read(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(timezone.utc))
    )
    await db.commit()
    return None

@router.delete("/{id}", status_code=status.HTTP_200_OK)
async def delete_notification(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Notification).where(Notification.id == id, Notification.user_id == user.id))
    n = res.scalar_one_or_none()
    if not n:
        raise AppException(code="notification_not_found", message="Notification not found.", status_code=status.HTTP_404_NOT_FOUND)
    await db.delete(n)
    await db.commit()
    return {"data": {"deleted_id": id}}

@router.post("/push-tokens", status_code=status.HTTP_201_CREATED)
async def register_push_token(req: PushTokenRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(AppInstallation).where(AppInstallation.push_token == req.push_token))
    inst = res.scalar_one_or_none()
    if inst:
        inst.last_seen_at = datetime.now(timezone.utc)
    else:
        inst = AppInstallation(user_id=user.id, platform=req.platform, push_token=req.push_token)
        db.add(inst)
    await db.commit()
    return {"data": {"message": "Push token registered."}}

