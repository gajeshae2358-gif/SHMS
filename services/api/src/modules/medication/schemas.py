from typing import Optional, List, Dict, Any
from datetime import date
from pydantic import BaseModel, Field

class MedicationCreateRequest(BaseModel):
    name: str
    strength_text: Optional[str] = "1 tablet"
    form: Optional[str] = "tablet"
    quantity_on_hand: Optional[int] = 30
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    times: List[str] = Field(default_factory=lambda: ["08:00", "20:00"])
    days: Optional[List[int]] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5, 6])
    tz: Optional[str] = "Asia/Kolkata"

class MedicationUpdateRequest(BaseModel):
    name: Optional[str] = None
    strength_text: Optional[str] = None
    active: Optional[bool] = None
    quantity_on_hand: Optional[int] = None

class DoseStatusUpdateRequest(BaseModel):
    status: str = Field(..., description="taken or skipped")
    reason: Optional[str] = None

class RefillRequest(BaseModel):
    quantity: int = Field(..., ge=1)

