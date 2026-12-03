from typing import Optional, Dict, Any, List
from datetime import date
from pydantic import BaseModel, Field

class UpdateUserRequest(BaseModel):
    email: Optional[str] = None
    phone: Optional[str] = None

class ProfileRequest(BaseModel):
    full_name: str
    date_of_birth: Optional[date] = None
    sex: Optional[str] = None
    height_cm: Optional[float] = Field(None, ge=30, le=280)
    weight_kg: Optional[float] = Field(None, ge=2, le=500)
    declared_context: Optional[Dict[str, Any]] = None
    emergency_info: Optional[Dict[str, Any]] = None

class SettingsUpdateRequest(BaseModel):
    language: Optional[str] = None
    theme: Optional[str] = None
    font_scale: Optional[float] = Field(None, ge=0.8, le=2.5)
    high_contrast: Optional[bool] = None
    simple_mode: Optional[bool] = None
    units: Optional[Dict[str, str]] = None

class ConsentRequest(BaseModel):
    purpose: str
    granted: bool
    policy_version: Optional[str] = "1.0"

