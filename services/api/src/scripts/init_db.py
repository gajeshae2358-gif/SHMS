"""
Production-safe database initialization entrypoint (idempotent).
Populates baseline clinical reference rules, metric definitions, compatible
wearable catalog, and IFCT 2017 nutrition catalog WITHOUT creating demo accounts.
"""

import asyncio
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from src.core.database import AsyncSessionLocal
from src.scripts.bootstrap_admin import bootstrap_admin_from_env
from src.scripts.seed import seed_reference_data


async def init_production_reference_data() -> None:
    async with AsyncSessionLocal() as db:
        await seed_reference_data(db)
        await bootstrap_admin_from_env(db)
        await db.commit()
    print("Production reference data initialized successfully.")


if __name__ == "__main__":
    asyncio.run(init_production_reference_data())
