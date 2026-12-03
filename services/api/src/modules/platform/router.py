from fastapi import APIRouter, Response, status
from src.core.config import settings
from src.core.database import check_database_health, engine

router = APIRouter(tags=["Platform Operations"])

@router.get("/health")
@router.get("/healthz")
async def liveness():
    return {"status": "ok"}

@router.get("/readyz")
async def readiness(response: Response):
    db_ok = await check_database_health()
    if not db_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "degraded", "database": "disconnected", "dialect": engine.dialect.name}
    return {"status": "ready", "database": "connected", "dialect": engine.dialect.name}

@router.get("/api/v1/meta/version")
async def api_version():
    return {
        "data": {
            "api_version": "1.0.0",
            "minimum_app_version": "1.0.0",
            "environment": settings.ENVIRONMENT,
        }
    }
