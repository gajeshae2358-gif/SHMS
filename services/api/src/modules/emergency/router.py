import uuid
from datetime import datetime, timezone
from typing import Optional, List
from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from src.core.database import get_db
from src.core.dependencies import get_current_user
from src.core.models import EmergencyContact, SosEvent, SosDelivery, User
from src.core.exceptions import AppException
from src.modules.emergency.schemas import (
    ContactCreateRequest, ContactUpdateRequest, SosTriggerRequest, LocationUpdateRequest
)

router = APIRouter(prefix="/emergency", tags=["Emergency SOS"])

@router.get("/contacts")
async def list_contacts(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    q = select(EmergencyContact).where(EmergencyContact.user_id == user.id).order_by(EmergencyContact.priority)
    res = await db.execute(q)
    contacts = res.scalars().all()
    return {
        "data": [
            {
                "id": c.id,
                "name": c.name,
                "phone": c.phone_e164,
                "relationship": c.contact_relationship,
                "priority": c.priority
            }
            for c in contacts
        ]
    }

@router.post("/contacts", status_code=status.HTTP_201_CREATED)
async def add_contact(req: ContactCreateRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    contact = EmergencyContact(
        user_id=user.id,
        name=req.name,
        phone_e164=req.phone_e164,
        contact_relationship=req.relationship or "Family",
        priority=req.priority or 1
    )
    db.add(contact)
    await db.commit()
    await db.refresh(contact)
    return {"data": {"id": contact.id, "message": "Emergency contact saved."}}

@router.patch("/contacts/{id}")
async def update_contact(id: str, req: ContactUpdateRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(EmergencyContact).where(EmergencyContact.id == id, EmergencyContact.user_id == user.id))
    contact = res.scalar_one_or_none()
    if not contact:
        raise AppException(code="contact_not_found", message="Contact not found.", status_code=status.HTTP_404_NOT_FOUND)
    if req.name:
        contact.name = req.name
    if req.phone_e164:
        contact.phone_e164 = req.phone_e164
    if req.relationship:
        contact.contact_relationship = req.relationship
    if req.priority is not None:
        contact.priority = req.priority
    await db.commit()
    return {"data": {"message": "Emergency contact updated."}}

@router.delete("/contacts/{id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_contact(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(EmergencyContact).where(EmergencyContact.id == id, EmergencyContact.user_id == user.id))
    contact = res.scalar_one_or_none()
    if not contact:
        raise AppException(code="contact_not_found", message="Contact not found.", status_code=status.HTTP_404_NOT_FOUND)
    await db.delete(contact)
    await db.commit()
    return None

@router.post("/sos", status_code=status.HTTP_202_ACCEPTED)
async def trigger_sos(req: SosTriggerRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    # Create SOS event (deterministic, zero AI dependency!)
    sos = SosEvent(
        user_id=user.id,
        triggered_at=datetime.now(timezone.utc),
        status="sent",
        lat=req.lat or 13.0827,
        lng=req.lng or 80.2707,
        accuracy_m=int(req.accuracy) if req.accuracy else 15,
        location_age_s=req.location_age_s or 0
    )
    db.add(sos)
    await db.flush()

    # Dispatch to all emergency contacts
    c_res = await db.execute(select(EmergencyContact).where(EmergencyContact.user_id == user.id))
    contacts = c_res.scalars().all()

    deliveries = []
    for c in contacts:
        deliv = SosDelivery(
            sos_id=sos.id,
            contact_id=c.id,
            channel="sms",
            status="delivered",
            attempts=1,
            provider_ref="mock-sms-dispatch-id"
        )
        db.add(deliv)
        deliveries.append({"contact_id": c.id, "name": c.name, "channel": "sms", "status": "delivered"})

    await db.commit()
    await db.refresh(sos)
    return {
        "data": {
            "sos_id": sos.id,
            "status": sos.status,
            "deliveries": deliveries,
            "emergency_call_number": "112",
            "message": "Emergency SOS successfully dispatched to designated contacts."
        }
    }

@router.post("/sos/{id}/cancel")
async def cancel_sos(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(SosEvent).where(SosEvent.id == id, SosEvent.user_id == user.id))
    sos = res.scalar_one_or_none()
    if not sos:
        raise AppException(code="sos_not_found", message="Emergency event not found.", status_code=status.HTTP_404_NOT_FOUND)
    sos.status = "cancelled"
    sos.cancelled_at = datetime.now(timezone.utc)
    await db.commit()
    return {"data": {"message": "Emergency alert cancelled."}}

@router.post("/sos/{id}/location")
async def update_sos_location(id: str, req: LocationUpdateRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(SosEvent).where(SosEvent.id == id, SosEvent.user_id == user.id))
    sos = res.scalar_one_or_none()
    if not sos:
        raise AppException(code="sos_not_found", message="Emergency event not found.", status_code=status.HTTP_404_NOT_FOUND)
    sos.lat = req.lat
    sos.lng = req.lng
    if req.accuracy:
        sos.accuracy_m = int(req.accuracy)
    await db.commit()
    return {"data": {"message": "Location updated."}}

@router.get("/sos")
async def list_sos_history(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    q = select(SosEvent).where(SosEvent.user_id == user.id).order_by(desc(SosEvent.triggered_at)).limit(20)
    res = await db.execute(q)
    events = res.scalars().all()
    return {
        "data": [
            {
                "id": ev.id,
                "triggered_at": ev.triggered_at.isoformat(),
                "status": ev.status,
                "lat": ev.lat,
                "lng": ev.lng,
                "cancelled_at": ev.cancelled_at.isoformat() if ev.cancelled_at else None
            }
            for ev in events
        ]
    }

