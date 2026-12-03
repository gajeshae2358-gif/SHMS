"""
Production-safe initial Administrator bootstrap script (no hardcoded credentials).

Usage options:
1. Automated first-boot via Render env vars:
   Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD (and optional BOOTSTRAP_ADMIN_NAME)
   and run `python -m src.scripts.init_db` or `python -m src.scripts.bootstrap_admin`.
2. Interactive one-off setup in Render Shell / local terminal:
   `python -m src.scripts.bootstrap_admin`
"""

import asyncio
import getpass
import os
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.database import AsyncSessionLocal
from src.core.models import User, UserProfile, UserRole, UserSetting
from src.core.security import hash_password


async def ensure_admin_account(
    db: AsyncSession,
    email: str,
    password: str,
    full_name: str = "System Admin",
) -> bool:
    norm_email = email.strip().lower()
    if "@" not in norm_email:
        raise ValueError("Admin email must be a valid email address.")
    if len(password) < 8:
        raise ValueError("Admin password must be at least 8 characters long.")

    existing_user = (
        await db.execute(select(User).where(User.email == norm_email, User.deleted_at.is_(None)))
    ).scalar_one_or_none()

    if existing_user:
        has_admin_role = (
            await db.execute(
                select(UserRole).where(UserRole.user_id == existing_user.id, UserRole.role == "admin")
            )
        ).scalar_one_or_none()
        if not has_admin_role:
            db.add(UserRole(user_id=existing_user.id, role="admin"))
            await db.flush()
            return True
        return False

    user = User(
        email=norm_email,
        password_hash=hash_password(password),
        status="active",
    )
    db.add(user)
    await db.flush()
    db.add(UserProfile(user_id=user.id, full_name=full_name.strip() or "System Admin"))
    db.add(UserRole(user_id=user.id, role="admin"))
    db.add(UserSetting(user_id=user.id, language="en", theme="dark"))
    await db.flush()
    return True


async def bootstrap_admin_from_env(db: AsyncSession) -> bool:
    email = (os.environ.get("BOOTSTRAP_ADMIN_EMAIL") or "").strip()
    password = os.environ.get("BOOTSTRAP_ADMIN_PASSWORD") or ""
    full_name = (os.environ.get("BOOTSTRAP_ADMIN_NAME") or "System Admin").strip()
    if not email or not password:
        return False
    created_or_promoted = await ensure_admin_account(db, email=email, password=password, full_name=full_name)
    if created_or_promoted:
        print(f"Bootstrapped admin account for {email.lower()}.")
    else:
        print(f"Admin account already exists for {email.lower()}; no changes needed.")
    return created_or_promoted


async def main() -> None:
    email = (os.environ.get("BOOTSTRAP_ADMIN_EMAIL") or "").strip()
    password = os.environ.get("BOOTSTRAP_ADMIN_PASSWORD") or ""
    full_name = (os.environ.get("BOOTSTRAP_ADMIN_NAME") or "System Admin").strip()

    if not email:
        email = input("Enter initial Admin email: ").strip()
    if not password:
        password = getpass.getpass("Enter initial Admin password (min 8 chars): ")

    async with AsyncSessionLocal() as db:
        changed = await ensure_admin_account(db, email=email, password=password, full_name=full_name)
        await db.commit()
    print("Admin bootstrap completed." if changed else "Admin account already exists.")


if __name__ == "__main__":
    asyncio.run(main())
