from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field

class ConnectDeviceRequest(BaseModel):
    display_name: str
    route: str = Field(..., description="health_connect, healthkit, ble, manufacturer_api")
    brand: Optional[str] = None
    model: Optional[str] = None
    registry_id: Optional[str] = None
    priority: Optional[int] = 100
    permissions: Optional[List[str]] = None
    subject_id: Optional[str] = None
    platform: Optional[str] = "android"
    ble_device_id: Optional[str] = None
    ble_services: Optional[List[str]] = None
    companion_app: Optional[str] = None

class DeviceUpdateRequest(BaseModel):
    display_name: Optional[str] = None
    priority: Optional[int] = None
    status: Optional[str] = None
    brand: Optional[str] = None
    model: Optional[str] = None
    ble_device_id: Optional[str] = None
    ble_services: Optional[List[str]] = None
    companion_app: Optional[str] = None

class DisconnectDeviceRequest(BaseModel):
    reason: Optional[str] = None

class ManualSyncTriggerRequest(BaseModel):
    trigger: Optional[str] = "manual"
    note: Optional[str] = None

class PermissionToggle(BaseModel):
    metric_code: str
    granted: bool

class DevicePermissionsRequest(BaseModel):
    permissions: List[PermissionToggle]

class SyncRecord(BaseModel):
    metric: str
    value: Any
    unit: str
    measured_at: str
    tz_offset_min: Optional[int] = 330
    source_record_id: Optional[str] = None
    origin_app: Optional[str] = None
    quality: Optional[str] = None

class SyncBatchRequest(BaseModel):
    device_id: str
    trigger: Optional[str] = "auto"
    idempotency_key: Optional[str] = None
    records: List[SyncRecord]


