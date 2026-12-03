import asyncio
from email.message import EmailMessage
import hashlib
import hmac
import logging
import secrets
import smtplib
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple

from fastapi import status
import httpx
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import settings
from src.core.exceptions import AppException
from src.core.models import (
    Consent,
    OtpChallenge,
    Session,
    User,
    UserProfile,
    UserRole,
    UserSetting,
)
from src.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    hash_token,
    verify_password,
)

logger = logging.getLogger("auth.service")

OTP_TTL_MINUTES = 10
OTP_MAX_ATTEMPTS = 5


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _hash_otp_code(challenge_id: str, code: str) -> str:
    msg = f"{challenge_id}:{code.strip()}".encode("utf-8")
    key = settings.SECRET_KEY.encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


class OtpDispatcher:
    @staticmethod
    def _build_message(code: str, purpose: str, language: str) -> Tuple[str, str]:
        is_ta = (language or "en").startswith("ta")
        action = "Login" if purpose == "login" else "Account Verification"
        if is_ta:
            subject = f"SHMS {action} குறியீடு"
            body = (
                f"உங்கள் Smart Health Monitoring System ஒருமுறை சரிபார்ப்பு குறியீடு: {code}\n"
                f"இந்த குறியீடு {OTP_TTL_MINUTES} நிமிடங்களில் காலாவதியாகும். இதை யாரிடமும் பகிர வேண்டாம்."
            )
        else:
            subject = f"Smart Health Monitoring System - {action} Code"
            body = (
                f"Your one-time verification code is: {code}\n"
                f"This code expires in {OTP_TTL_MINUTES} minutes. Do not share it with anyone."
            )
        return subject, body

    @staticmethod
    def _send_smtp_sync(to_email: str, subject: str, body: str) -> None:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_FROM_EMAIL or settings.SMTP_USERNAME or "noreply@shms.health"
        msg["To"] = to_email
        msg.set_content(body)

        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
            if settings.SMTP_USE_TLS:
                server.starttls()
            if settings.SMTP_USERNAME and settings.SMTP_PASSWORD:
                server.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
            server.send_message(msg)

    @staticmethod
    async def send_otp(contact: str, code: str, purpose: str, language: str = "en") -> None:
        """
        Dispatch OTP through configured Email (SMTP) or SMS (Twilio) transport.
        Never exposes OTP codes in API responses or logs.
        """
        subject, body = OtpDispatcher._build_message(code, purpose, language)

        if "@" in contact and settings.EMAIL_PROVIDER.strip().lower() == "smtp":
            if not settings.SMTP_HOST:
                raise AppException(
                    code="otp_provider_misconfigured",
                    message="SMTP_HOST is not configured for email OTP delivery.",
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            try:
                await asyncio.to_thread(OtpDispatcher._send_smtp_sync, contact, subject, body)
                logger.info("Sent %s email OTP challenge via SMTP.", purpose)
                return
            except Exception as exc:
                logger.error("SMTP OTP delivery failed (%s).", type(exc).__name__)
                raise AppException(
                    code="otp_delivery_failed",
                    message="Unable to deliver verification email. Please try again later.",
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

        if "@" not in contact and settings.SMS_PROVIDER.strip().lower() == "twilio":
            sid = (settings.TWILIO_ACCOUNT_SID or "").strip()
            tok = (settings.TWILIO_AUTH_TOKEN or "").strip()
            sender = (settings.TWILIO_FROM_NUMBER or "").strip()
            if not (sid and tok and sender):
                raise AppException(
                    code="otp_provider_misconfigured",
                    message="Twilio credentials are not configured for SMS OTP delivery.",
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.post(
                        url,
                        auth=(sid, tok),
                        data={"To": contact, "From": sender, "Body": body},
                    )
                if resp.status_code >= 400:
                    logger.error("Twilio OTP delivery returned HTTP %s.", resp.status_code)
                    raise AppException(
                        code="otp_delivery_failed",
                        message="Unable to deliver verification SMS. Please try again later.",
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
                logger.info("Sent %s SMS OTP challenge via Twilio.", purpose)
                return
            except AppException:
                raise
            except Exception as exc:
                logger.error("Twilio OTP delivery failed (%s).", type(exc).__name__)
                raise AppException(
                    code="otp_delivery_failed",
                    message="Unable to deliver verification SMS. Please try again later.",
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

        logger.info(
            "Dispatched %s OTP challenge via mock transport (email=%s, sms=%s).",
            purpose,
            settings.EMAIL_PROVIDER,
            settings.SMS_PROVIDER,
        )


class AuthService:
    @staticmethod
    async def initiate_registration(
        db: AsyncSession,
        contact: str,
        language: str,
        consent: Dict[str, Any],
        password: Optional[str],
    ) -> str:
        norm_contact = contact.strip().lower() if "@" in contact else contact.strip()
        q = select(User).where(or_(User.email == norm_contact, User.phone_e164 == norm_contact))
        res = await db.execute(q)
        if res.scalar_one_or_none():
            raise AppException(
                code="user_exists",
                message="Account already exists for this contact.",
                status_code=status.HTTP_409_CONFLICT,
            )

        challenge_id = str(uuid.uuid4())
        otp_code = f"{secrets.randbelow(900000) + 100000}"
        pwd_hash = hash_password(password) if password else None

        challenge = OtpChallenge(
            id=challenge_id,
            purpose="register",
            contact=norm_contact,
            code_hash=_hash_otp_code(challenge_id, otp_code),
            language=language or "en",
            consent=consent,
            password_hash=pwd_hash,
            attempts=0,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=OTP_TTL_MINUTES),
        )
        db.add(challenge)
        await db.commit()

        await OtpDispatcher.send_otp(norm_contact, otp_code, purpose="register", language=language or "en")
        return challenge_id

    @staticmethod
    async def verify_otp_and_create_user(
        db: AsyncSession,
        reg_id: str,
        code: str,
        password: Optional[str],
    ) -> Tuple[User, str, str]:
        res = await db.execute(
            select(OtpChallenge).where(OtpChallenge.id == reg_id, OtpChallenge.purpose == "register")
        )
        challenge = res.scalar_one_or_none()
        if not challenge or challenge.consumed_at is not None:
            raise AppException(
                code="invalid_registration",
                message="Registration request expired or not found.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        now = datetime.now(timezone.utc)
        if _ensure_utc(challenge.expires_at) < now:
            raise AppException(
                code="otp_expired",
                message="Verification code has expired.",
                status_code=status.HTTP_410_GONE,
            )

        if challenge.attempts >= OTP_MAX_ATTEMPTS:
            raise AppException(
                code="otp_attempts_exceeded",
                message="Maximum OTP attempts exceeded. Please request a new verification code.",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        expected_hash = _hash_otp_code(challenge.id, code)
        if not hmac.compare_digest(challenge.code_hash, expected_hash):
            challenge.attempts += 1
            await db.commit()
            raise AppException(
                code="invalid_otp",
                message="Invalid one-time verification code.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        challenge.consumed_at = now
        contact = challenge.contact
        is_email = "@" in contact
        if password:
            pwd_hash = hash_password(password)
        elif challenge.password_hash:
            pwd_hash = challenge.password_hash
        else:
            raise AppException(
                code="password_required",
                message="A password is required to complete account registration.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        user = User(
            id=str(uuid.uuid4()),
            email=contact.lower() if is_email else None,
            phone_e164=contact if not is_email else None,
            password_hash=pwd_hash,
            status="active",
        )
        db.add(user)
        await db.flush()

        db.add(
            UserProfile(
                user_id=user.id,
                full_name="New Member",
                declared_context={"conditions": [], "allergies": []},
            )
        )
        db.add(UserRole(user_id=user.id, role="primary_user"))
        db.add(UserSetting(user_id=user.id, language=challenge.language or "en", theme="dark"))

        consent_obj = challenge.consent or {}
        db.add(
            Consent(
                user_id=user.id,
                purpose=consent_obj.get("purpose", "health_data"),
                policy_version=consent_obj.get("version", "1.0"),
                granted=True,
            )
        )

        family_id = str(uuid.uuid4())
        session_id = str(uuid.uuid4())
        raw_refresh = str(uuid.uuid4())
        access_token = create_access_token({"sub": user.id, "role": "primary_user", "sid": session_id})
        refresh_token = create_refresh_token({"sub": user.id, "jti": raw_refresh, "family": family_id})

        db.add(
            Session(
                id=session_id,
                user_id=user.id,
                refresh_hash=hash_token(raw_refresh),
                family_id=family_id,
                expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            )
        )
        await db.commit()
        await db.refresh(user)
        return user, access_token, refresh_token

    @staticmethod
    async def initiate_login_otp(
        db: AsyncSession, contact: str, language: str = "en"
    ) -> str:
        norm_contact = contact.strip().lower() if "@" in contact else contact.strip()
        q = select(User).where(
            or_(User.email == norm_contact, User.phone_e164 == norm_contact),
            User.deleted_at.is_(None),
            User.status != "disabled",
        )
        user = (await db.execute(q)).scalar_one_or_none()
        if not user:
            raise AppException(
                code="invalid_credentials",
                message="No active account found for this contact.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        challenge_id = str(uuid.uuid4())
        otp_code = f"{secrets.randbelow(900000) + 100000}"
        db.add(
            OtpChallenge(
                id=challenge_id,
                purpose="login",
                contact=norm_contact,
                code_hash=_hash_otp_code(challenge_id, otp_code),
                language=language or "en",
                attempts=0,
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=OTP_TTL_MINUTES),
            )
        )
        await db.commit()
        await OtpDispatcher.send_otp(norm_contact, otp_code, purpose="login", language=language or "en")
        return challenge_id

    @staticmethod
    async def login(
        db: AsyncSession,
        contact: str,
        password: Optional[str],
        otp: Optional[str],
        challenge_id: Optional[str] = None,
    ) -> Tuple[User, str, str, str, str]:
        norm_contact = contact.strip().lower() if "@" in contact else contact.strip()
        q = select(User).where(
            or_(User.email == norm_contact, User.phone_e164 == norm_contact),
            User.deleted_at.is_(None),
            User.status != "disabled",
        )
        user = (await db.execute(q)).scalar_one_or_none()
        if not user:
            raise AppException(
                code="invalid_credentials",
                message="Invalid contact or password.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        now = datetime.now(timezone.utc)
        if user.status == "locked" and user.locked_until:
            if _ensure_utc(user.locked_until) > now:
                raise AppException(
                    code="account_locked",
                    message="Account is temporarily locked due to failed attempts.",
                    status_code=status.HTTP_423_LOCKED,
                )

        valid = False
        if password and user.password_hash:
            valid = verify_password(password, user.password_hash)
        elif otp and challenge_id:
            ch_res = await db.execute(
                select(OtpChallenge).where(
                    OtpChallenge.id == challenge_id,
                    OtpChallenge.purpose == "login",
                    OtpChallenge.contact == norm_contact,
                )
            )
            challenge = ch_res.scalar_one_or_none()
            if (
                challenge
                and challenge.consumed_at is None
                and _ensure_utc(challenge.expires_at) >= now
                and challenge.attempts < OTP_MAX_ATTEMPTS
            ):
                if hmac.compare_digest(challenge.code_hash, _hash_otp_code(challenge.id, otp)):
                    challenge.consumed_at = now
                    valid = True
                else:
                    challenge.attempts += 1

        if not valid:
            user.failed_logins += 1
            if user.failed_logins >= 5:
                user.status = "locked"
                user.locked_until = now + timedelta(minutes=15)
            await db.commit()
            raise AppException(
                code="invalid_credentials",
                message="Invalid contact or password.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        user.failed_logins = 0
        user.locked_until = None

        roles = (await db.execute(select(UserRole.role).where(UserRole.user_id == user.id))).scalars().all()
        primary_role = roles[0] if roles else "primary_user"
        full_name = (
            await db.execute(select(UserProfile.full_name).where(UserProfile.user_id == user.id))
        ).scalar_one_or_none() or (user.email or "User")

        family_id = str(uuid.uuid4())
        session_id = str(uuid.uuid4())
        raw_refresh = str(uuid.uuid4())
        access_token = create_access_token({"sub": user.id, "role": primary_role, "sid": session_id})
        refresh_token = create_refresh_token({"sub": user.id, "jti": raw_refresh, "family": family_id})

        db.add(
            Session(
                id=session_id,
                user_id=user.id,
                refresh_hash=hash_token(raw_refresh),
                family_id=family_id,
                expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            )
        )
        await db.commit()
        return user, access_token, refresh_token, primary_role, full_name

    @staticmethod
    async def rotate_refresh_token(db: AsyncSession, refresh_token_str: str) -> Tuple[str, str]:
        payload = decode_token(refresh_token_str)
        if not payload or payload.get("type") != "refresh":
            raise AppException(
                code="invalid_token",
                message="Invalid refresh token.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        user_id = payload.get("sub")
        raw_jti = payload.get("jti")
        family_id = payload.get("family")
        token_hash = hash_token(raw_jti)
        now = datetime.now(timezone.utc)

        res = await db.execute(select(Session).where(Session.refresh_hash == token_hash))
        session = res.scalar_one_or_none()

        if not session or session.revoked_at is not None:
            if family_id:
                all_sessions = await db.execute(select(Session).where(Session.family_id == family_id))
                for s in all_sessions.scalars().all():
                    if s.revoked_at is None:
                        s.revoked_at = now
                await db.commit()
            raise AppException(
                code="token_reuse_detected",
                message="Token reuse detected or session revoked.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        if _ensure_utc(session.expires_at) < now:
            session.revoked_at = now
            await db.commit()
            raise AppException(
                code="refresh_token_expired",
                message="Refresh token has expired. Please sign in again.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        session.revoked_at = now

        roles = (await db.execute(select(UserRole.role).where(UserRole.user_id == user_id))).scalars().all()
        primary_role = roles[0] if roles else "primary_user"

        new_session_id = str(uuid.uuid4())
        new_raw_jti = str(uuid.uuid4())
        access_token = create_access_token({"sub": user_id, "role": primary_role, "sid": new_session_id})
        new_refresh = create_refresh_token({"sub": user_id, "jti": new_raw_jti, "family": family_id})

        db.add(
            Session(
                id=new_session_id,
                user_id=user_id,
                refresh_hash=hash_token(new_raw_jti),
                family_id=family_id,
                expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            )
        )
        await db.commit()
        return access_token, new_refresh

    @staticmethod
    async def revoke_sessions_for_logout(
        db: AsyncSession,
        user_id: str,
        access_sid: Optional[str] = None,
        refresh_token_str: Optional[str] = None,
        all_sessions: bool = False,
    ) -> int:
        now = datetime.now(timezone.utc)
        revoked_count = 0

        if refresh_token_str:
            payload = decode_token(refresh_token_str)
            if payload and payload.get("sub") == user_id and payload.get("family"):
                fam_sessions = (
                    await db.execute(
                        select(Session).where(
                            Session.family_id == payload["family"],
                            Session.user_id == user_id,
                            Session.revoked_at.is_(None),
                        )
                    )
                ).scalars().all()
                for s in fam_sessions:
                    s.revoked_at = now
                    revoked_count += 1

        if access_sid and not all_sessions:
            sess = (
                await db.execute(
                    select(Session).where(
                        Session.id == access_sid,
                        Session.user_id == user_id,
                    )
                )
            ).scalar_one_or_none()
            if sess:
                fam_sessions = (
                    await db.execute(
                        select(Session).where(
                            Session.family_id == sess.family_id,
                            Session.user_id == user_id,
                            Session.revoked_at.is_(None),
                        )
                    )
                ).scalars().all()
                for s in fam_sessions:
                    s.revoked_at = now
                    revoked_count += 1

        # If all_sessions requested OR legacy token without sid/refresh_token, revoke all active user sessions
        if all_sessions or (not access_sid and not refresh_token_str):
            user_sessions = (
                await db.execute(
                    select(Session).where(Session.user_id == user_id, Session.revoked_at.is_(None))
                )
            ).scalars().all()
            for s in user_sessions:
                s.revoked_at = now
                revoked_count += 1

        await db.commit()
        return revoked_count
