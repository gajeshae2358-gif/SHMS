from typing import Optional
from fastapi import APIRouter, Body, Depends, Header, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.database import get_db
from src.core.dependencies import get_current_user
from src.core.models import User
from src.core.security import decode_token
from src.modules.auth.schemas import (
    LoginOtpRequest,
    LoginRequest,
    LogoutRequest,
    RefreshRequest,
    RegisterRequest,
    VerifyOtpRequest,
)
from src.modules.auth.service import AuthService

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", status_code=status.HTTP_202_ACCEPTED)
async def register(req: RegisterRequest, db: AsyncSession = Depends(get_db)):
    reg_id = await AuthService.initiate_registration(
        db, req.contact, req.language, req.consent, req.password
    )
    return {"data": {"registration_id": reg_id, "message": "Verification code sent."}}


@router.post("/verify-otp", status_code=status.HTTP_201_CREATED)
async def verify_otp(req: VerifyOtpRequest, db: AsyncSession = Depends(get_db)):
    user, access_token, refresh_token = await AuthService.verify_otp_and_create_user(
        db, req.registration_id, req.code, req.password
    )
    return {
        "data": {
            "user": {
                "id": user.id,
                "email": user.email,
                "phone": user.phone_e164,
                "status": user.status,
            },
            "access_token": access_token,
            "refresh_token": refresh_token,
            "expires_in": 900,
        }
    }


@router.post("/login/otp", status_code=status.HTTP_202_ACCEPTED)
async def request_login_otp(req: LoginOtpRequest, db: AsyncSession = Depends(get_db)):
    challenge_id = await AuthService.initiate_login_otp(db, req.contact, req.language)
    return {"data": {"challenge_id": challenge_id, "message": "Login verification code sent."}}


@router.post("/login")
async def login(req: LoginRequest, db: AsyncSession = Depends(get_db)):
    user, access_token, refresh_token, role, full_name = await AuthService.login(
        db, req.contact, req.password, req.otp, req.challenge_id
    )
    return {
        "data": {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "expires_in": 900,
            "user_id": user.id,
            "role": role,
            "full_name": full_name,
            "email": user.email,
        }
    }


@router.post("/refresh")
async def refresh(req: RefreshRequest, db: AsyncSession = Depends(get_db)):
    access_token, new_refresh = await AuthService.rotate_refresh_token(db, req.refresh_token)
    return {
        "data": {
            "access_token": access_token,
            "refresh_token": new_refresh,
            "expires_in": 900,
        }
    }


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    req: Optional[LogoutRequest] = Body(default=None),
    authorization: Optional[str] = Header(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    access_sid: Optional[str] = None
    if authorization and authorization.startswith("Bearer "):
        payload = decode_token(authorization.split(" ")[1])
        if payload:
            access_sid = payload.get("sid")

    await AuthService.revoke_sessions_for_logout(
        db=db,
        user_id=user.id,
        access_sid=access_sid,
        refresh_token_str=req.refresh_token if req else None,
        all_sessions=req.all_sessions if req else False,
    )
    return None
