from typing import Optional, List
from pydantic import BaseModel, Field

class InviteRequest(BaseModel):
    contact: str = Field(..., description="Mobile number or email")
    role: str = Field("caregiver", description="family_member or caregiver")
    permissions: List[str] = Field(default_factory=lambda: ["vitals", "medication", "sos_alerts", "ai_summary"])

class UpdatePermissionsRequest(BaseModel):
    category: str
    allowed: bool

class PermissionsBatchRequest(BaseModel):
    permissions: List[UpdatePermissionsRequest]

