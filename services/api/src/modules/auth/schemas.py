from typing import Optional, Dict, Any
from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    contact: str = Field(..., description="Mobile number E.164 or email")
    language: str = Field("en", description="Preferred language (en, ta)")
    consent: Dict[str, Any] = Field(..., description="Consent acknowledgment")
    password: Optional[str] = Field(None, min_length=8)


class VerifyOtpRequest(BaseModel):
    registration_id: str
    code: str = Field(..., min_length=6, max_length=6)
    password: Optional[str] = Field(None, min_length=8)


class LoginOtpRequest(BaseModel):
    contact: str = Field(..., description="Registered email or mobile contact")
    language: str = Field("en", description="Preferred language (en, ta)")


class LoginRequest(BaseModel):
    contact: str
    password: Optional[str] = None
    otp: Optional[str] = None
    challenge_id: Optional[str] = None


class RefreshRequest(BaseModel):
    refresh_token: str


class LogoutRequest(BaseModel):
    refresh_token: Optional[str] = None
    all_sessions: bool = False


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    expires_in: int
    user_id: str
    role: str
