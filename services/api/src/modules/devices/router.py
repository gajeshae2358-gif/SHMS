import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from fastapi import APIRouter, Depends, Header, Query, status
from sqlalchemy import and_, desc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.database import get_db
from src.core.dependencies import get_current_user, get_user_roles, verify_subject_access
from src.core.exceptions import AppException
from src.core.models import (
    Device,
    DeviceConnection,
    DeviceRegistry,
    HealthReading,
    MetricType,
    SyncRun,
    User,
)
from src.modules.devices.adapters import (
    ALL_CANONICAL_METRICS,
    BLE_SIG_PROFILES,
    SUPPORTED_ROUTES,
    AdapterRegistry,
    decode_external_ref,
    encode_external_ref,
    normalize_ble_uuid,
)
from src.modules.devices.schemas import (
    ConnectDeviceRequest,
    DevicePermissionsRequest,
    DeviceUpdateRequest,
    DisconnectDeviceRequest,
    ManualSyncTriggerRequest,
    SyncBatchRequest,
)
from src.modules.health.service import HealthService

router = APIRouter(tags=["Devices & Wearables"])


async def _get_device_or_404(device_id: str, db: AsyncSession) -> Device:
    res = await db.execute(select(Device).where(Device.id == device_id))
    device = res.scalar_one_or_none()
    if not device:
        raise AppException(
            code="device_not_found",
            message="Device not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return device


async def _authorize_device_read(user: User, device: Device, db: AsyncSession) -> str:
    return await verify_subject_access(user, device.user_id, "vitals", db)


async def _authorize_device_write(user: User, target_user_id: str, db: AsyncSession) -> str:
    if target_user_id != user.id:
        roles = await get_user_roles(user.id, db)
        if "admin" not in roles:
            raise AppException(
                code="forbidden_scope",
                message="Only the device owner or an administrator may modify devices or upload telemetry.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        user_res = await db.execute(
            select(User).where(User.id == target_user_id, User.deleted_at.is_(None))
        )
        if not user_res.scalar_one_or_none():
            raise AppException(
                code="user_not_found",
                message="Target candidate account does not exist.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
    return target_user_id


def _compute_permission_status(
    permissions: List[Dict[str, Any]], supported_metrics: List[str]
) -> str:
    granted_count = sum(1 for p in permissions if p["granted"])
    if granted_count == 0:
        return "none"
    if supported_metrics:
        granted_set = {p["metric_code"] for p in permissions if p["granted"]}
        if all(m in granted_set for m in supported_metrics):
            return "granted"
        return "partial"
    if granted_count == len(permissions):
        return "granted"
    return "partial"


async def _serialize_device(
    db: AsyncSession, device: Device, include_history: bool = False
) -> Dict[str, Any]:
    meta = decode_external_ref(device.external_ref)
    reg: Optional[DeviceRegistry] = None
    if device.registry_id:
        reg_res = await db.execute(
            select(DeviceRegistry).where(DeviceRegistry.id == device.registry_id)
        )
        reg = reg_res.scalar_one_or_none()

    brand = (reg.brand if reg else None) or meta.get("brand")
    model = (reg.model if reg else None) or meta.get("model")
    reg_metrics = list(reg.metrics) if reg and reg.metrics else None

    capabilities = AdapterRegistry.resolve_capabilities(
        route=device.route,
        brand=brand,
        model=model,
        registry_metrics=reg_metrics,
        ble_services=meta.get("ble_services") or None,
    )

    conn_res = await db.execute(
        select(DeviceConnection).where(DeviceConnection.device_id == device.id)
    )
    conns = conn_res.scalars().all()
    permissions = [
        {
            "metric_code": c.metric_code,
            "granted": c.granted,
            "updated_at": c.updated_at.isoformat() if c.updated_at else None,
        }
        for c in conns
    ]

    runs_limit = 10 if include_history else 1
    run_res = await db.execute(
        select(SyncRun)
        .where(SyncRun.device_id == device.id)
        .order_by(desc(SyncRun.started_at))
        .limit(runs_limit)
    )
    runs = run_res.scalars().all()
    latest_run = None
    if runs:
        r0 = runs[0]
        latest_run = {
            "id": r0.id,
            "trigger": r0.trigger,
            "started_at": r0.started_at.isoformat() if r0.started_at else None,
            "finished_at": r0.finished_at.isoformat() if r0.finished_at else None,
            "accepted": r0.accepted,
            "duplicates": r0.duplicates,
            "rejected": r0.rejected,
            "error_code": r0.error_code,
        }

    supported_metrics = capabilities.get("supported_metrics", [])
    payload: Dict[str, Any] = {
        "id": device.id,
        "user_id": device.user_id,
        "registry_id": device.registry_id,
        "display_name": device.display_name,
        "brand": brand,
        "manufacturer": brand,
        "model": model,
        "platform": meta.get("platform") or (reg.platform if reg else None),
        "route": device.route,
        "priority": device.priority,
        "status": device.status,
        "connection_status": device.status,
        "permission_status": _compute_permission_status(permissions, supported_metrics),
        "last_sync_at": device.last_sync_at.isoformat() if device.last_sync_at else None,
        "removed_at": device.removed_at.isoformat() if device.removed_at else None,
        "companion_app": meta.get("companion_app"),
        "ble_device_id": meta.get("ble_device_id"),
        "ble_services": meta.get("ble_services") or capabilities.get("ble_service_uuids", []),
        "supported_metrics": supported_metrics,
        "unsupported_metrics": capabilities.get("unsupported_metrics", []),
        "capabilities": capabilities,
        "permissions": permissions,
        "latest_sync_run": latest_run,
    }
    if include_history:
        payload["sync_runs"] = [
            {
                "id": r.id,
                "trigger": r.trigger,
                "started_at": r.started_at.isoformat() if r.started_at else None,
                "finished_at": r.finished_at.isoformat() if r.finished_at else None,
                "accepted": r.accepted,
                "duplicates": r.duplicates,
                "rejected": r.rejected,
                "error_code": r.error_code,
            }
            for r in runs
        ]
    return payload


@router.get("/devices/catalog")
async def get_device_catalog(
    brand: Optional[str] = Query(None),
    platform: Optional[str] = Query(None),
    route: Optional[str] = Query(None),
    metric: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = select(DeviceRegistry)
    if brand:
        q = q.where(DeviceRegistry.brand.ilike(f"%{brand.strip()}%"))
    if platform:
        q = q.where(DeviceRegistry.platform == platform.strip().lower())
    if route:
        q = q.where(DeviceRegistry.route == route.strip().lower())

    res = await db.execute(q.order_by(DeviceRegistry.brand, DeviceRegistry.model))
    rows = res.scalars().all()

    items: List[Dict[str, Any]] = []
    seen_keys = set()
    for reg in rows:
        caps = AdapterRegistry.resolve_capabilities(
            route=reg.route,
            brand=reg.brand,
            model=reg.model,
            registry_metrics=list(reg.metrics or []),
        )
        supported = caps["supported_metrics"]
        if metric and metric not in supported:
            continue
        seen_keys.add((reg.brand.lower(), reg.model.lower(), reg.platform, reg.route))
        items.append(
            {
                "id": reg.id,
                "brand": reg.brand,
                "model": reg.model,
                "platform": reg.platform,
                "route": reg.route,
                "support_level": reg.support_level,
                "metrics": supported,
                "supported_metrics": supported,
                "unsupported_metrics": caps["unsupported_metrics"],
                "companion_apps": caps["companion_apps"],
                "requires_companion_app": caps["requires_companion_app"],
                "ble_service_uuids": caps["ble_service_uuids"],
                "limitations": caps["integration_notes"],
                "evidence": reg.evidence,
            }
        )

    # Supplement from static adapter profiles if a fresh/unseeded DB lacks entries
    for prof in AdapterRegistry.list_brand_profiles():
        if brand and brand.strip().lower() not in prof["brand"].lower():
            continue
        if platform and prof["platform"] not in (platform.strip().lower(), "universal", "cloud"):
            continue
        if route and prof["route"] != route.strip().lower():
            continue
        if metric and metric not in prof["supported_metrics"]:
            continue
        model_label = " / ".join(prof["models"])
        key = (prof["brand"].lower(), model_label.lower(), prof["platform"], prof["route"])
        if any(
            k[0] == prof["brand"].lower() and k[3] == prof["route"] and k[2] == prof["platform"]
            for k in seen_keys
        ):
            continue
        seen_keys.add(key)
        items.append(
            {
                "id": None,
                "brand": prof["brand"],
                "model": model_label,
                "platform": prof["platform"],
                "route": prof["route"],
                "support_level": prof["support_level"],
                "metrics": prof["supported_metrics"],
                "supported_metrics": prof["supported_metrics"],
                "unsupported_metrics": prof["unsupported_metrics"],
                "companion_apps": prof["companion_apps"],
                "requires_companion_app": prof["requires_companion_app"],
                "ble_service_uuids": prof["ble_services"],
                "limitations": prof["limitations"],
                "evidence": prof["evidence"],
            }
        )

    return {
        "data": {
            "adapters": AdapterRegistry.list_adapters(),
            "ble_sig_profiles": BLE_SIG_PROFILES,
            "items": items,
        }
    }


@router.get("/devices/registry/check")
async def check_compatibility(
    brand: str = Query(...),
    model: str = Query(...),
    platform: str = Query("android"),
    route: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = select(DeviceRegistry).where(
        DeviceRegistry.brand.ilike(f"%{brand.strip()}%"),
        DeviceRegistry.platform.in_([platform.strip().lower(), "universal", "cloud"]),
    )
    if route:
        q = q.where(DeviceRegistry.route == route.strip().lower())
    res = await db.execute(q)
    candidates = res.scalars().all()

    match: Optional[DeviceRegistry] = None
    model_norm = model.strip().lower()
    for c in candidates:
        c_model = c.model.lower()
        if model_norm == c_model or model_norm in c_model or c_model in model_norm:
            match = c
            break
    if not match and candidates:
        match = candidates[0]

    if match:
        caps = AdapterRegistry.resolve_capabilities(
            route=match.route,
            brand=match.brand,
            model=match.model,
            registry_metrics=list(match.metrics or []),
        )
        return {
            "data": {
                "id": match.id,
                "brand": match.brand,
                "model": match.model,
                "platform": match.platform,
                "route": match.route,
                "support_level": match.support_level,
                "metrics": caps["supported_metrics"],
                "supported_metrics": caps["supported_metrics"],
                "unsupported_metrics": caps["unsupported_metrics"],
                "companion_apps": caps["companion_apps"],
                "requires_companion_app": caps["requires_companion_app"],
                "limitations": caps["integration_notes"],
                "evidence": match.evidence,
            }
        }

    prof = AdapterRegistry.match_brand_profile(brand, model, route=route, platform=platform)
    if prof:
        caps = AdapterRegistry.resolve_capabilities(
            route=prof.route,
            brand=prof.brand,
            model=model,
            registry_metrics=list(prof.supported_metrics),
        )
        return {
            "data": {
                "id": None,
                "brand": prof.brand,
                "model": model,
                "platform": prof.platform,
                "route": prof.route,
                "support_level": prof.support_level,
                "metrics": caps["supported_metrics"],
                "supported_metrics": caps["supported_metrics"],
                "unsupported_metrics": caps["unsupported_metrics"],
                "companion_apps": caps["companion_apps"],
                "requires_companion_app": caps["requires_companion_app"],
                "limitations": prof.limitations,
                "evidence": prof.evidence,
            }
        }

    return {
        "data": {
            "id": None,
            "brand": brand,
            "model": model,
            "platform": platform,
            "route": route or ("ble" if platform == "universal" else "health_connect"),
            "support_level": "unverified",
            "metrics": [],
            "supported_metrics": [],
            "unsupported_metrics": list(ALL_CANONICAL_METRICS),
            "companion_apps": [],
            "requires_companion_app": platform in ("android", "ios"),
            "limitations": (
                "Unverified brand/model. Only open Bluetooth SIG GATT characteristics or "
                "official companion-app Android Health Connect / Apple HealthKit exports can be synced."
            ),
            "evidence": "Not yet verified in DeviceRegistry; runtime BLE GATT / Health Connect discovery required.",
        }
    }


@router.get("/devices")
async def list_devices(
    subject_id: Optional[str] = Query(None),
    include_removed: bool = Query(False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target_user_id = await verify_subject_access(user, subject_id, "vitals", db)
    q = select(Device).where(Device.user_id == target_user_id)
    if not include_removed:
        q = q.where(Device.removed_at.is_(None))
    q = q.order_by(Device.priority, Device.display_name)
    res = await db.execute(q)
    devices = res.scalars().all()
    serialized = [await _serialize_device(db, d) for d in devices]
    return {"data": serialized}


@router.post("/devices/connect", status_code=status.HTTP_201_CREATED)
async def connect_device(
    req: ConnectDeviceRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if req.route not in SUPPORTED_ROUTES:
        raise AppException(
            code="unsupported_route",
            message=f"Integration route '{req.route}' is invalid. Allowed: {', '.join(SUPPORTED_ROUTES)}.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    target_user_id = await _authorize_device_write(
        user, req.subject_id or user.id, db
    )

    reg: Optional[DeviceRegistry] = None
    if req.registry_id:
        reg_res = await db.execute(
            select(DeviceRegistry).where(DeviceRegistry.id == req.registry_id)
        )
        reg = reg_res.scalar_one_or_none()
        if not reg:
            raise AppException(
                code="registry_entry_not_found",
                message="Specified device registry model was not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
    elif req.brand:
        reg_q = select(DeviceRegistry).where(
            DeviceRegistry.brand.ilike(f"%{req.brand.strip()}%"),
            DeviceRegistry.route == req.route,
        )
        reg_res = await db.execute(reg_q)
        reg = reg_res.scalars().first()

    brand = req.brand or (reg.brand if reg else None)
    model = req.model or (reg.model if reg else None)
    reg_metrics = list(reg.metrics) if reg and reg.metrics else None

    capabilities = AdapterRegistry.resolve_capabilities(
        route=req.route,
        brand=brand,
        model=model,
        registry_metrics=reg_metrics,
        ble_services=req.ble_services,
    )
    supported_metrics = capabilities.get("supported_metrics", [])

    # Determine initial permission metric codes cleanly without violating FK constraints
    requested_metrics = (
        req.permissions
        if req.permissions is not None
        else (supported_metrics or [])
    )
    m_res = await db.execute(select(MetricType.code))
    valid_metric_codes = set(m_res.scalars().all())
    for m in requested_metrics:
        if m not in valid_metric_codes:
            raise AppException(
                code="unknown_metric",
                message=f"Metric '{m}' is not supported by the system.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

    ext_ref = encode_external_ref(
        brand=brand,
        model=model,
        ble_device_id=req.ble_device_id,
        ble_services=req.ble_services or capabilities.get("ble_service_uuids"),
        companion_app=req.companion_app
        or (capabilities["companion_apps"][0] if capabilities.get("companion_apps") else None),
        platform=req.platform or (reg.platform if reg else "android"),
    )

    device = Device(
        user_id=target_user_id,
        registry_id=reg.id if reg else req.registry_id,
        display_name=req.display_name,
        route=req.route,
        priority=req.priority if req.priority is not None else 100,
        status="connected",
        external_ref=ext_ref,
        last_sync_at=None,  # Pairing != successful health data synchronization
    )
    db.add(device)
    await db.flush()

    for m in requested_metrics:
        is_supported = (not supported_metrics) or (m in supported_metrics)
        db.add(
            DeviceConnection(
                device_id=device.id,
                metric_code=m,
                granted=is_supported,
            )
        )

    await db.commit()
    await db.refresh(device)
    serialized = await _serialize_device(db, device)
    serialized["message"] = "Device paired/connected. Grant permissions and sync to ingest telemetry."
    return {"data": serialized}


@router.get("/devices/{id}")
async def get_device(
    id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_read(user, device, db)
    return {"data": await _serialize_device(db, device, include_history=True)}


@router.patch("/devices/{id}")
async def update_device(
    id: str,
    req: DeviceUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_write(user, device.user_id, db)

    if req.display_name is not None:
        device.display_name = req.display_name
    if req.priority is not None:
        device.priority = req.priority
    if req.status is not None:
        if req.status not in ("connected", "syncing", "disconnected", "error"):
            raise AppException(
                code="invalid_status",
                message="Invalid device connection status.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        device.status = req.status

    if any(
        v is not None
        for v in (req.brand, req.model, req.ble_device_id, req.ble_services, req.companion_app)
    ):
        existing = decode_external_ref(device.external_ref)
        device.external_ref = encode_external_ref(
            brand=req.brand if req.brand is not None else existing.get("brand"),
            model=req.model if req.model is not None else existing.get("model"),
            ble_device_id=(
                req.ble_device_id
                if req.ble_device_id is not None
                else existing.get("ble_device_id")
            ),
            ble_services=(
                req.ble_services
                if req.ble_services is not None
                else existing.get("ble_services")
            ),
            companion_app=(
                req.companion_app
                if req.companion_app is not None
                else existing.get("companion_app")
            ),
            platform=existing.get("platform"),
        )

    await db.commit()
    return {"data": await _serialize_device(db, device)}


@router.post("/devices/{id}/disconnect")
async def disconnect_device_connection(
    id: str,
    req: Optional[DisconnectDeviceRequest] = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_write(user, device.user_id, db)
    if device.removed_at is not None:
        raise AppException(
            code="device_removed",
            message="Removed device cannot be disconnected.",
            status_code=status.HTTP_409_CONFLICT,
        )
    device.status = "disconnected"
    await db.commit()
    return {
        "data": {
            "id": device.id,
            "status": device.status,
            "message": "Device disconnected. Historical synced readings remain preserved.",
        }
    }


@router.post("/devices/{id}/reconnect")
async def reconnect_device_connection(
    id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_write(user, device.user_id, db)
    if device.removed_at is not None:
        raise AppException(
            code="device_removed",
            message="Device was permanently removed. Please add it again.",
            status_code=status.HTTP_409_CONFLICT,
        )
    device.status = "connected"
    await db.commit()
    return {
        "data": {
            "id": device.id,
            "status": device.status,
            "message": "Device connection restored.",
        }
    }


@router.delete("/devices/{id}")
async def remove_device(
    id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_write(user, device.user_id, db)
    device.status = "disconnected"
    device.removed_at = datetime.now(timezone.utc)
    await db.commit()
    return {"data": {"message": "Device disconnected and removed from active list."}}


@router.get("/devices/{id}/permissions")
async def get_device_permissions(
    id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_read(user, device, db)

    res = await db.execute(
        select(DeviceConnection).where(DeviceConnection.device_id == id)
    )
    conns = res.scalars().all()
    return {
        "data": [
            {
                "metric_code": c.metric_code,
                "granted": c.granted,
                "updated_at": c.updated_at.isoformat() if c.updated_at else None,
            }
            for c in conns
        ]
    }


@router.put("/devices/{id}/permissions")
async def update_device_permissions(
    id: str,
    req: DevicePermissionsRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_write(user, device.user_id, db)
    if device.removed_at is not None:
        raise AppException(
            code="device_removed",
            message="Cannot modify permissions on a removed device.",
            status_code=status.HTTP_409_CONFLICT,
        )

    m_res = await db.execute(select(MetricType.code))
    valid_metrics = set(m_res.scalars().all())
    for p in req.permissions:
        if p.metric_code not in valid_metrics:
            raise AppException(
                code="unknown_metric",
                message=f"Metric '{p.metric_code}' is not supported.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

    now = datetime.now(timezone.utc)
    for p in req.permissions:
        res = await db.execute(
            select(DeviceConnection).where(
                DeviceConnection.device_id == id,
                DeviceConnection.metric_code == p.metric_code,
            )
        )
        conn = res.scalar_one_or_none()
        if conn:
            conn.granted = p.granted
            conn.updated_at = now
        else:
            db.add(
                DeviceConnection(
                    device_id=id,
                    metric_code=p.metric_code,
                    granted=p.granted,
                    updated_at=now,
                )
            )

    await db.commit()
    return {"data": {"message": "Device permissions updated."}}


@router.post("/devices/{id}/sync", status_code=status.HTTP_202_ACCEPTED)
async def trigger_manual_sync(
    id: str,
    req: Optional[ManualSyncTriggerRequest] = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_write(user, device.user_id, db)

    if device.removed_at is not None:
        raise AppException(
            code="device_removed",
            message="Cannot sync a removed device.",
            status_code=status.HTTP_409_CONFLICT,
        )
    if device.status == "disconnected":
        raise AppException(
            code="device_disconnected",
            message="Device is currently disconnected. Reconnect before syncing.",
            status_code=status.HTTP_409_CONFLICT,
        )

    now = datetime.now(timezone.utc)
    trigger = (req.trigger if req and req.trigger else "manual")

    if device.route == "manufacturer_api":
        token_res = await db.execute(
            select(DeviceConnection).where(
                DeviceConnection.device_id == device.id,
                DeviceConnection.token_ref.is_not(None),
            )
        )
        if not token_res.scalars().first():
            sync_run = SyncRun(
                device_id=device.id,
                trigger=trigger,
                started_at=now,
                finished_at=now,
                accepted=0,
                duplicates=0,
                rejected=0,
                error_code="oauth_not_configured",
                idempotency_key=str(uuid.uuid4()),
            )
            db.add(sync_run)
            await db.commit()
            return {
                "data": {
                    "sync_run_id": sync_run.id,
                    "status": "requires_authorization",
                    "error_code": "oauth_not_configured",
                    "message": "Official manufacturer OAuth authorization is required before cloud sync.",
                }
            }

    sync_run = SyncRun(
        device_id=device.id,
        trigger=trigger,
        started_at=now,
        finished_at=now,
        accepted=0,
        duplicates=0,
        rejected=0,
        idempotency_key=str(uuid.uuid4()),
    )
    db.add(sync_run)
    await db.commit()
    return {
        "data": {
            "sync_run_id": sync_run.id,
            "status": "awaiting_client_batch",
            "message": (
                "Sync session queued. Device measurements must arrive from the paired "
                "BLE/Health Connect transport without fabricating data."
            ),
        }
    }


@router.get("/devices/{id}/sync-runs")
async def list_sync_runs(
    id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
):
    device = await _get_device_or_404(id, db)
    await _authorize_device_read(user, device, db)

    q = (
        select(SyncRun)
        .where(SyncRun.device_id == id)
        .order_by(desc(SyncRun.started_at))
        .limit(20)
    )
    res = await db.execute(q)
    runs = res.scalars().all()
    return {
        "data": [
            {
                "id": r.id,
                "trigger": r.trigger,
                "started_at": r.started_at.isoformat() if r.started_at else None,
                "finished_at": r.finished_at.isoformat() if r.finished_at else None,
                "accepted": r.accepted,
                "duplicates": r.duplicates,
                "rejected": r.rejected,
                "error_code": r.error_code,
            }
            for r in runs
        ]
    }


def _parse_iso_timestamp(raw_ts: str) -> Optional[datetime]:
    if not raw_ts or not isinstance(raw_ts, str):
        return None
    try:
        dt = datetime.fromisoformat(raw_ts.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


async def _process_sync_batch(
    req: SyncBatchRequest,
    idempotency_key: Optional[str],
    user: User,
    db: AsyncSession,
) -> Dict[str, Any]:
    key = (idempotency_key or req.idempotency_key or "").strip() or str(uuid.uuid4())

    dev = await _get_device_or_404(req.device_id, db)
    await _authorize_device_write(user, dev.user_id, db)

    if dev.removed_at is not None:
        raise AppException(
            code="device_removed",
            message="Removed device cannot accept sync batches.",
            status_code=status.HTTP_409_CONFLICT,
        )
    if dev.status == "disconnected":
        raise AppException(
            code="device_disconnected",
            message="Device is disconnected. Reconnect before uploading telemetry.",
            status_code=status.HTTP_409_CONFLICT,
        )

    # Check batch-level idempotency safely
    existing_run_res = await db.execute(
        select(SyncRun).where(SyncRun.idempotency_key == key)
    )
    existing_run = existing_run_res.scalar_one_or_none()
    if existing_run:
        if existing_run.device_id != dev.id:
            raise AppException(
                code="idempotency_key_conflict",
                message="Idempotency key has already been used by a different device.",
                status_code=status.HTTP_409_CONFLICT,
            )
        return {
            "data": {
                "sync_run_id": existing_run.id,
                "accepted": 0,
                "duplicates": len(req.records),
                "rejected": [],
                "alerts_triggered": 0,
                "idempotent_replay": True,
            }
        }

    # Resolve granted metrics & adapter capabilities for this device
    perm_res = await db.execute(
        select(DeviceConnection).where(
            DeviceConnection.device_id == dev.id,
            DeviceConnection.granted == True,
        )
    )
    granted_metrics = {c.metric_code for c in perm_res.scalars().all()}

    meta = decode_external_ref(dev.external_ref)
    reg: Optional[DeviceRegistry] = None
    if dev.registry_id:
        reg = (
            await db.execute(
                select(DeviceRegistry).where(DeviceRegistry.id == dev.registry_id)
            )
        ).scalar_one_or_none()

    capabilities = AdapterRegistry.resolve_capabilities(
        route=dev.route,
        brand=(reg.brand if reg else None) or meta.get("brand"),
        model=(reg.model if reg else None) or meta.get("model"),
        registry_metrics=list(reg.metrics) if reg and reg.metrics else None,
        ble_services=meta.get("ble_services") or None,
    )
    adapter = AdapterRegistry.get_adapter(dev.route)
    supported_metrics = set(capabilities.get("supported_metrics") or [])

    accepted = 0
    duplicates = 0
    alerts_triggered = 0
    rejected: List[Dict[str, Any]] = []
    seen_in_batch: set[Tuple[str, str]] = set()
    started_at = datetime.now(timezone.utc)

    try:
        for idx, rec in enumerate(req.records):
            if rec.metric not in granted_metrics:
                rejected.append(
                    {
                        "index": idx,
                        "metric": rec.metric,
                        "reason": "permission_denied",
                        "message": f"Permission for '{rec.metric}' is not granted on this device.",
                    }
                )
                continue

            if supported_metrics and rec.metric not in supported_metrics:
                rejected.append(
                    {
                        "index": idx,
                        "metric": rec.metric,
                        "reason": "unsupported_device_metric",
                        "message": f"Metric '{rec.metric}' is not supported by this device profile.",
                    }
                )
                continue

            meas_time = _parse_iso_timestamp(rec.measured_at)
            if not meas_time:
                rejected.append(
                    {
                        "index": idx,
                        "metric": rec.metric,
                        "reason": "invalid_timestamp",
                        "message": "Measurement timestamp must be a valid ISO-8601 datetime.",
                    }
                )
                continue

            # Intra-batch + DB duplicate prevention via source_record_id
            if rec.source_record_id:
                dedup_key = (rec.metric, rec.source_record_id)
                if dedup_key in seen_in_batch:
                    duplicates += 1
                    continue

                dup_res = await db.execute(
                    select(HealthReading.id).where(
                        HealthReading.user_id == dev.user_id,
                        HealthReading.metric_code == rec.metric,
                        HealthReading.source_type == "device",
                        HealthReading.source_record_id == rec.source_record_id,
                    )
                )
                if dup_res.scalar_one_or_none():
                    seen_in_batch.add(dedup_key)
                    duplicates += 1
                    continue

            normalized_unit = (
                adapter.normalize_unit(rec.metric, rec.unit) if adapter else rec.unit
            )
            origin_app = rec.origin_app or meta.get("companion_app")

            try:
                # Isolate each record inside a SAVEPOINT so invalid records never corrupt the batch
                async with db.begin_nested():
                    _, eval_res = await HealthService.record_reading(
                        db=db,
                        user_id=dev.user_id,
                        metric=rec.metric,
                        value=rec.value,
                        unit=normalized_unit,
                        measured_at=meas_time,
                        source_type="device",
                        device_id=dev.id,
                        source_record_id=rec.source_record_id,
                        origin_app=origin_app,
                        quality=rec.quality,
                        tz_offset_min=rec.tz_offset_min if rec.tz_offset_min is not None else 330,
                        commit=False,
                    )
                if rec.source_record_id:
                    seen_in_batch.add((rec.metric, rec.source_record_id))
                accepted += 1
                if eval_res.get("status") in ("at_risk", "critical"):
                    alerts_triggered += 1
            except AppException as exc:
                rejected.append(
                    {
                        "index": idx,
                        "metric": rec.metric,
                        "reason": exc.code,
                        "message": exc.message,
                    }
                )
            except IntegrityError:
                duplicates += 1

        finished_at = datetime.now(timezone.utc)
        if accepted > 0 or (duplicates > 0 and not rejected):
            dev.last_sync_at = finished_at
        dev.status = "connected"

        sync_run = SyncRun(
            device_id=dev.id,
            trigger=req.trigger or "auto",
            started_at=started_at,
            finished_at=finished_at,
            accepted=accepted,
            duplicates=duplicates,
            rejected=len(rejected),
            idempotency_key=key,
        )
        db.add(sync_run)
        await db.commit()
        await db.refresh(sync_run)
    except AppException:
        await db.rollback()
        raise
    except Exception as exc:
        await db.rollback()
        raise AppException(
            code="sync_batch_failed",
            message=f"Device synchronization batch rolled back safely: {str(exc)}",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    return {
        "data": {
            "sync_run_id": sync_run.id,
            "accepted": accepted,
            "duplicates": duplicates,
            "rejected": rejected,
            "alerts_triggered": alerts_triggered,
            "idempotent_replay": False,
        }
    }


@router.post("/sync/batches")
async def upload_sync_batch(
    req: SyncBatchRequest,
    idempotency_key: Optional[str] = Header(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _process_sync_batch(req, idempotency_key, user, db)


@router.post("/devices/sync/batches")
async def upload_device_sync_batch_alias(
    req: SyncBatchRequest,
    idempotency_key: Optional[str] = Header(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _process_sync_batch(req, idempotency_key, user, db)
