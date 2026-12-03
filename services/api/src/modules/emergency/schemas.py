from typing import Optional, List
from pydantic import BaseModel, Field

class ContactCreateRequest(BaseModel):
    name: str
    phone_e164: str = Field(..., pattern=r"^\+?[1-9]\d{7,14}$")
    relationship: Optional[str] = "Family"
    priority: Optional[int] = 1

class ContactUpdateRequest(BaseModel):
    name: Optional[str] = None
    phone_e164: Optional[str] = None
    relationship: Optional[str] = None
    priority: Optional[int] = None

class SosTriggerRequest(BaseModel):
    lat: Optional[float] = None
    lng: Optional[float] = None
    accuracy: Optional[float] = None
    location_age_s: Optional[int] = 0

class LocationUpdateRequest(BaseModel):
    lat: float
    lng: float
    accuracy: Optional[float] = None

