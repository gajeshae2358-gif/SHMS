from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from src.core.config import settings
from src.core.database import engine, Base
from src.core.exceptions import AppException, app_exception_handler

# Import all routers
from src.modules.auth.router import router as auth_router
from src.modules.users.router import router as users_router
from src.modules.health.router import router as health_router
from src.modules.devices.router import router as devices_router
from src.modules.medication.router import router as medication_router
from src.modules.food_nutrition.router import router as food_router
from src.modules.ai_assistant.router import router as ai_router
from src.modules.emergency.router import router as emergency_router
from src.modules.family.router import router as family_router
from src.modules.notifications.router import router as notifications_router
from src.modules.reports.router import router as reports_router
from src.modules.platform.router import router as platform_router
from src.modules.admin.router import router as admin_router

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize SQLite tables automatically in dev/SQLite; PostgreSQL production uses Alembic migrations.
    if settings.DATABASE_URL.startswith("sqlite") or settings.ENVIRONMENT != "production":
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()

app = FastAPI(
    title=settings.APP_NAME,
    description="Backend API for AI-Powered Smart Health Monitoring System with Wearable Integration & AI Health Assistant",
    version="1.0.0",
    debug=settings.DEBUG,
    docs_url="/docs" if settings.ENABLE_DOCS else None,
    redoc_url="/redoc" if settings.ENABLE_DOCS else None,
    lifespan=lifespan
)

# CORS — restricted to configured ALLOWED_ORIGINS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)

# Exception handlers
app.add_exception_handler(AppException, app_exception_handler)

# Mount platform probes
app.include_router(platform_router)

# Mount domain API routers under /api/v1
api_v1 = settings.API_V1_PREFIX
app.include_router(auth_router, prefix=api_v1)
app.include_router(users_router, prefix=api_v1)
app.include_router(health_router, prefix=api_v1)
app.include_router(devices_router, prefix=api_v1)
app.include_router(medication_router, prefix=api_v1)
app.include_router(food_router, prefix=api_v1)
app.include_router(ai_router, prefix=api_v1)
app.include_router(emergency_router, prefix=api_v1)
app.include_router(family_router, prefix=api_v1)
app.include_router(notifications_router, prefix=api_v1)
app.include_router(reports_router, prefix=api_v1)
app.include_router(admin_router, prefix=api_v1)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("src.main:app", host="0.0.0.0", port=8000, reload=True)

