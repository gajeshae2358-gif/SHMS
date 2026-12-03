from __future__ import annotations

import json
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple


SUPPORTED_ROUTES: Tuple[str, ...] = ("ble", "health_connect", "healthkit", "manufacturer_api")

ALL_CANONICAL_METRICS: Tuple[str, ...] = (
    "heart_rate",
    "spo2",
    "bp",
    "body_temp",
    "glucose",
    "steps",
    "sleep",
    "respiratory_rate",
)

# Standard Bluetooth SIG GATT Health Profiles (UUID 16-bit normalized lowercase)
BLE_SIG_PROFILES: Dict[str, Dict[str, Any]] = {
    "180d": {
        "service_name": "Heart Rate Service",
        "characteristic_uuid": "2a37",
        "metric": "heart_rate",
        "unit": "bpm",
    },
    "1822": {
        "service_name": "Pulse Oximeter Service",
        "characteristic_uuid": "2a5f",
        "metric": "spo2",
        "unit": "percent",
    },
    "1810": {
        "service_name": "Blood Pressure Service",
        "characteristic_uuid": "2a35",
        "metric": "bp",
        "unit": "mmHg",
    },
    "1809": {
        "service_name": "Health Thermometer Service",
        "characteristic_uuid": "2a1c",
        "metric": "body_temp",
        "unit": "celsius",
    },
    "1808": {
        "service_name": "Glucose Service",
        "characteristic_uuid": "2a18",
        "metric": "glucose",
        "unit": "mg_dl",
    },
}

METRIC_CANONICAL_UNITS: Dict[str, Tuple[str, ...]] = {
    "heart_rate": ("bpm", "count/min"),
    "spo2": ("percent", "%"),
    "bp": ("mmHg", "mmhg"),
    "body_temp": ("celsius", "c", "°c"),
    "glucose": ("mg_dl", "mg/dl"),
    "steps": ("count", "steps"),
    "sleep": ("minutes", "min"),
    "respiratory_rate": ("breaths_min", "breaths/min"),
}

CANONICAL_UNIT_MAP: Dict[str, str] = {
    "heart_rate": "bpm",
    "spo2": "percent",
    "bp": "mmHg",
    "body_temp": "celsius",
    "glucose": "mg_dl",
    "steps": "count",
    "sleep": "minutes",
    "respiratory_rate": "breaths_min",
}


@dataclass(frozen=True)
class BrandIntegrationProfile:
    brand: str
    models: Tuple[str, ...]
    platform: str
    route: str
    support_level: str  # supported, partial, unsupported, unverified
    supported_metrics: Tuple[str, ...]
    companion_apps: Tuple[str, ...] = field(default_factory=tuple)
    companion_packages: Tuple[str, ...] = field(default_factory=tuple)
    ble_services: Tuple[str, ...] = field(default_factory=tuple)
    requires_companion_app: bool = False
    limitations: str = ""
    evidence: str = ""


BRAND_PROFILES: Tuple[BrandIntegrationProfile, ...] = (
    BrandIntegrationProfile(
        brand="ICE",
        models=("ICE Smart", "ICE One", "ICE Fit", "ICE Smart Band"),
        platform="android",
        route="health_connect",
        support_level="partial",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep"),
        companion_apps=("ICE Smart", "ICE fit", "ICE BAND"),
        requires_companion_app=True,
        limitations=(
            "Watch uses proprietary companion BLE sync; connect watch in ICE Smart / ICE fit app "
            "and enable Android Health Connect sharing. Blood pressure and blood glucose are unsupported."
        ),
        evidence="ICE Smart companion app Android Health Connect bridge supported.",
    ),
    BrandIntegrationProfile(
        brand="Samsung",
        models=("Galaxy Watch 4/5/6/7", "Galaxy Fit3"),
        platform="android",
        route="health_connect",
        support_level="supported",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep", "body_temp"),
        companion_apps=("Samsung Health", "Galaxy Wearable"),
        companion_packages=("com.sec.android.app.shealth",),
        requires_companion_app=True,
        limitations=(
            "Requires Samsung Health synced to Android Health Connect. BP telemetry is restricted to "
            "calibrated regions via Samsung Health Monitor and excluded by default."
        ),
        evidence="Verified with Samsung Health to Android Health Connect Jetpack client.",
    ),
    BrandIntegrationProfile(
        brand="boAt",
        models=("Wave Call", "Storm", "Lunar", "Ultima"),
        platform="android",
        route="health_connect",
        support_level="partial",
        supported_metrics=("heart_rate", "steps", "sleep"),
        companion_apps=("boAt Crest", "boAt Wearables"),
        requires_companion_app=True,
        limitations=(
            "Proprietary BLE watch protocol; requires boAt Crest with Health Connect permissions enabled. "
            "Budget models using legacy apps without Health Connect export cannot sync automatically."
        ),
        evidence="boAt Crest app to Android Health Connect partial bridge verified.",
    ),
    BrandIntegrationProfile(
        brand="Noise",
        models=("ColorFit Pro 4/5", "Pulse", "Halo"),
        platform="android",
        route="health_connect",
        support_level="partial",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep"),
        companion_apps=("NoiseFit",),
        companion_packages=("com.noisefit",),
        requires_companion_app=True,
        limitations=(
            "Uses proprietary BLE sync to NoiseFit; Android Health Connect sharing must be enabled in NoiseFit. "
            "No direct unencrypted BLE vitals GATT stream or BP support."
        ),
        evidence="NoiseFit companion app to Android Health Connect verified.",
    ),
    BrandIntegrationProfile(
        brand="Fire-Boltt",
        models=("Gladiator", "Ninja", "Phoenix", "Cobra"),
        platform="android",
        route="health_connect",
        support_level="partial",
        supported_metrics=("heart_rate", "steps", "sleep"),
        companion_apps=("Da Fit", "Fire-Boltt"),
        companion_packages=("com.crrepa.band.dafit",),
        requires_companion_app=True,
        limitations=(
            "ODM firmware varies by model; requires companion app (e.g., Da Fit) with Health Connect enabled. "
            "Estimated BP/SpO2 on budget bands are not clinically exposed."
        ),
        evidence="Da Fit companion app bridge verified for heart rate, steps, and sleep.",
    ),
    BrandIntegrationProfile(
        brand="Amazfit",
        models=("GTR", "GTS", "Bip", "Balance", "T-Rex"),
        platform="android",
        route="health_connect",
        support_level="supported",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep"),
        companion_apps=("Zepp",),
        companion_packages=("com.huami.watch.hmwatchmanager",),
        requires_companion_app=True,
        limitations=(
            "Requires Zepp app Health Connect sync enabled. Proprietary Readiness/PAI scores remain in Zepp; "
            "blood pressure and glucose are unsupported."
        ),
        evidence="Zepp companion app Android Health Connect integration verified.",
    ),
    BrandIntegrationProfile(
        brand="Xiaomi",
        models=("Smart Band 7/8/9", "Watch S1/S3"),
        platform="android",
        route="health_connect",
        support_level="supported",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep"),
        companion_apps=("Mi Fitness", "Zepp Life"),
        companion_packages=("com.xiaomi.wearable",),
        requires_companion_app=True,
        limitations=(
            "Encrypted BLE session prevents third-party direct BLE reads; requires Mi Fitness with "
            "Health Connect permissions turned on."
        ),
        evidence="Mi Fitness Android Health Connect integration verified.",
    ),
    BrandIntegrationProfile(
        brand="Fitbit",
        models=("Charge 5/6", "Versa 4", "Sense 2", "Inspire 3"),
        platform="android",
        route="health_connect",
        support_level="supported",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep", "respiratory_rate", "body_temp"),
        companion_apps=("Fitbit",),
        companion_packages=("com.fitbit.FitbitMobile",),
        requires_companion_app=True,
        limitations=(
            "Direct BLE GATT vitals are locked; sync runs via Fitbit app -> Health Connect "
            "(or official Fitbit Web API when OAuth2 is configured)."
        ),
        evidence="Fitbit mobile Health Connect export verified.",
    ),
    BrandIntegrationProfile(
        brand="Fitbit",
        models=("Fitbit Cloud OAuth2 (Web API)",),
        platform="cloud",
        route="manufacturer_api",
        support_level="partial",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep", "respiratory_rate"),
        companion_apps=("Fitbit Web API",),
        requires_companion_app=False,
        limitations=(
            "Requires official Fitbit OAuth2 developer credentials and user consent grant; "
            "cannot sync until partner OAuth tokens are authorized."
        ),
        evidence="Official Fitbit Web API OAuth2 adapter contract.",
    ),
    BrandIntegrationProfile(
        brand="Garmin",
        models=("Venu", "Forerunner", "Fenix", "Vivoactive"),
        platform="android",
        route="health_connect",
        support_level="supported",
        supported_metrics=("heart_rate", "steps", "sleep"),
        companion_apps=("Garmin Connect",),
        companion_packages=("com.garmin.android.apps.connectmobile",),
        requires_companion_app=True,
        limitations=(
            "Garmin Connect v5.14.1+ provides one-way write to Android Health Connect for HR, steps, and sleep. "
            "Proprietary metrics (Body Battery, HRV Status, VO2 Max) and BP do not export to Health Connect."
        ),
        evidence="Garmin Connect Android Health Connect one-way sync verified.",
    ),
    BrandIntegrationProfile(
        brand="Garmin",
        models=("Garmin Health API (Partner Cloud)",),
        platform="cloud",
        route="manufacturer_api",
        support_level="partial",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep", "respiratory_rate"),
        companion_apps=("Garmin Health API",),
        requires_companion_app=False,
        limitations=(
            "Enterprise Garmin Health API requires partner approval and OAuth1/2 authorization."
        ),
        evidence="Official Garmin Health API adapter contract.",
    ),
    BrandIntegrationProfile(
        brand="Google",
        models=("Pixel Watch", "Pixel Watch 2", "Pixel Watch 3"),
        platform="android",
        route="health_connect",
        support_level="supported",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep", "body_temp", "respiratory_rate"),
        companion_apps=("Fitbit", "Google Fit"),
        companion_packages=("com.google.android.apps.fitness", "com.fitbit.FitbitMobile"),
        requires_companion_app=True,
        limitations="Wear OS watch syncs via Fitbit/Health Connect; BP is not natively measured.",
        evidence="Native Android Health Connect integration verified.",
    ),
    BrandIntegrationProfile(
        brand="Apple",
        models=("Apple Watch Series 8/9/10/Ultra",),
        platform="ios",
        route="healthkit",
        support_level="supported",
        supported_metrics=("heart_rate", "spo2", "steps", "sleep", "respiratory_rate"),
        companion_apps=("Apple Health",),
        requires_companion_app=False,
        limitations="Requires iOS device with HealthKit authorization; cannot sync directly on Android or Web.",
        evidence="Verified with HealthKit iOS framework testing.",
    ),
    BrandIntegrationProfile(
        brand="OMRON",
        models=("Complete Blood Pressure Monitor", "Evolv BLE"),
        platform="android",
        route="ble",
        support_level="supported",
        supported_metrics=("bp", "heart_rate"),
        ble_services=("1810", "180d"),
        requires_companion_app=False,
        limitations="Standard Bluetooth SIG Blood Pressure Profile (0x1810); requires device pairing first.",
        evidence="Standard Bluetooth SIG Blood Pressure Profile 0x1810 verified.",
    ),
    BrandIntegrationProfile(
        brand="Standard BLE",
        models=("Generic BLE Health Monitor (GATT SIG)",),
        platform="universal",
        route="ble",
        support_level="supported",
        supported_metrics=("heart_rate", "spo2", "bp", "body_temp", "glucose"),
        ble_services=("180d", "1822", "1810", "1809", "1808"),
        requires_companion_app=False,
        limitations=(
            "Only measurements actively exposed via standard Bluetooth SIG GATT services "
            "(0x180D HR, 0x1822 SpO2, 0x1810 BP, 0x1809 Temp, 0x1808 Glucose) are supported. "
            "Consumer watches using encrypted/proprietary BLE characteristics are excluded."
        ),
        evidence="Bluetooth SIG standard GATT health profiles.",
    ),
)


def normalize_ble_uuid(raw_uuid: str) -> str:
    """Normalize a 16-bit or 128-bit Bluetooth SIG UUID to its lowercase 16-bit short code where standard."""
    cleaned = raw_uuid.strip().lower().removeprefix("0x")
    # Standard Bluetooth Base UUID: 0000xxxx-0000-1000-8000-00805f9b34fb
    m = re.fullmatch(r"0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb", cleaned)
    if m:
        return m.group(1)
    if re.fullmatch(r"[0-9a-f]{4}", cleaned):
        return cleaned
    return cleaned


def encode_external_ref(
    brand: Optional[str] = None,
    model: Optional[str] = None,
    ble_device_id: Optional[str] = None,
    ble_services: Optional[List[str]] = None,
    companion_app: Optional[str] = None,
    platform: Optional[str] = None,
) -> Optional[str]:
    """Pack compact device identity metadata into Device.external_ref (max 255 chars) without schema changes."""
    payload: Dict[str, Any] = {}
    if brand:
        payload["b"] = brand[:40]
    if model:
        payload["m"] = model[:50]
    if ble_device_id:
        payload["ble"] = ble_device_id[:48]
    if ble_services:
        normalized = [normalize_ble_uuid(s) for s in ble_services if s][:8]
        if normalized:
            payload["svc"] = normalized
    if companion_app:
        payload["app"] = companion_app[:50]
    if platform:
        payload["pf"] = platform[:16]
    if not payload:
        return None
    encoded = json.dumps(payload, separators=(",", ":"))
    if len(encoded) <= 255:
        return encoded
    # Drop verbose optional keys gracefully if near 255 char cap
    payload.pop("svc", None)
    encoded = json.dumps(payload, separators=(",", ":"))
    if len(encoded) <= 255:
        return encoded
    payload.pop("app", None)
    return json.dumps(payload, separators=(",", ":"))[:255]


def decode_external_ref(external_ref: Optional[str]) -> Dict[str, Any]:
    """Decode compact Device.external_ref metadata safely; tolerate legacy plain-string values."""
    if not external_ref:
        return {}
    raw = external_ref.strip()
    if raw.startswith("{"):
        try:
            data = json.loads(raw)
            if isinstance(data, dict):
                return {
                    "brand": data.get("b"),
                    "model": data.get("m"),
                    "ble_device_id": data.get("ble"),
                    "ble_services": data.get("svc") or [],
                    "companion_app": data.get("app"),
                    "platform": data.get("pf"),
                }
        except Exception:
            pass
    return {"raw_ref": raw}


class DeviceAdapter(ABC):
    """Extensible base class for wearable/sensor transport adapters."""

    route: str
    display_name: str

    @abstractmethod
    def describe_capabilities(
        self,
        brand: Optional[str] = None,
        model: Optional[str] = None,
        registry_metrics: Optional[List[str]] = None,
        ble_services: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Return honest supported/unsupported metric breakdown and integration constraints."""

    def normalize_unit(self, metric: str, unit: str) -> str:
        """Normalize incoming device unit synonyms into canonical MetricType units."""
        clean = (unit or "").strip().lower()
        accepted = METRIC_CANONICAL_UNITS.get(metric)
        canonical = CANONICAL_UNIT_MAP.get(metric, unit)
        if accepted and clean in accepted:
            return canonical
        return unit


class BleGattAdapter(DeviceAdapter):
    route = "ble"
    display_name = "Bluetooth Low Energy (Standard SIG GATT)"

    def describe_capabilities(
        self,
        brand: Optional[str] = None,
        model: Optional[str] = None,
        registry_metrics: Optional[List[str]] = None,
        ble_services: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        discovered_metrics: List[str] = []
        service_uuids: List[str] = []
        if ble_services:
            for raw in ble_services:
                short = normalize_ble_uuid(raw)
                service_uuids.append(short)
                profile = BLE_SIG_PROFILES.get(short)
                if profile and profile["metric"] not in discovered_metrics:
                    discovered_metrics.append(profile["metric"])

        supported = discovered_metrics or list(registry_metrics or [])
        if not supported and brand:
            prof = AdapterRegistry.match_brand_profile(brand, model, route="ble")
            if prof:
                supported = list(prof.supported_metrics)
                service_uuids = list(prof.ble_services)

        unsupported = [m for m in ALL_CANONICAL_METRICS if m not in supported]
        return {
            "route": self.route,
            "adapter": self.display_name,
            "supported_metrics": supported,
            "unsupported_metrics": unsupported,
            "ble_service_uuids": service_uuids,
            "requires_companion_app": False,
            "companion_apps": [],
            "integration_notes": (
                "Supports open Bluetooth SIG GATT services only (0x180D HR, 0x1822 SpO2, 0x1810 BP, "
                "0x1809 Temp, 0x1808 Glucose). Proprietary watch protocols require companion app sync."
            ),
        }


class HealthConnectAdapter(DeviceAdapter):
    route = "health_connect"
    display_name = "Android Health Connect"

    def describe_capabilities(
        self,
        brand: Optional[str] = None,
        model: Optional[str] = None,
        registry_metrics: Optional[List[str]] = None,
        ble_services: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        prof = AdapterRegistry.match_brand_profile(brand, model, route="health_connect")
        supported = list(registry_metrics or (prof.supported_metrics if prof else []))
        unsupported = [m for m in ALL_CANONICAL_METRICS if m not in supported]
        return {
            "route": self.route,
            "adapter": self.display_name,
            "supported_metrics": supported,
            "unsupported_metrics": unsupported,
            "ble_service_uuids": [],
            "requires_companion_app": prof.requires_companion_app if prof else True,
            "companion_apps": list(prof.companion_apps) if prof else [],
            "integration_notes": (
                prof.limitations
                if prof
                else (
                    "Reads only metrics exported by the manufacturer companion app to Android Health Connect. "
                    "Unsupported or unexported metrics will not appear until enabled in the companion app."
                )
            ),
        }


class HealthKitAdapter(DeviceAdapter):
    route = "healthkit"
    display_name = "Apple HealthKit"

    def describe_capabilities(
        self,
        brand: Optional[str] = None,
        model: Optional[str] = None,
        registry_metrics: Optional[List[str]] = None,
        ble_services: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        prof = AdapterRegistry.match_brand_profile(brand, model, route="healthkit")
        supported = list(registry_metrics or (prof.supported_metrics if prof else ["heart_rate", "steps", "sleep"]))
        unsupported = [m for m in ALL_CANONICAL_METRICS if m not in supported]
        return {
            "route": self.route,
            "adapter": self.display_name,
            "supported_metrics": supported,
            "unsupported_metrics": unsupported,
            "ble_service_uuids": [],
            "requires_companion_app": False,
            "companion_apps": ["Apple Health"],
            "integration_notes": (
                prof.limitations
                if prof
                else "Requires iOS HealthKit read permissions; unavailable on Android or Web browsers."
            ),
        }


class ManufacturerCloudAdapter(DeviceAdapter):
    route = "manufacturer_api"
    display_name = "Manufacturer Cloud API (Official OAuth2)"

    def describe_capabilities(
        self,
        brand: Optional[str] = None,
        model: Optional[str] = None,
        registry_metrics: Optional[List[str]] = None,
        ble_services: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        prof = AdapterRegistry.match_brand_profile(brand, model, route="manufacturer_api")
        supported = list(registry_metrics or (prof.supported_metrics if prof else []))
        unsupported = [m for m in ALL_CANONICAL_METRICS if m not in supported]
        return {
            "route": self.route,
            "adapter": self.display_name,
            "supported_metrics": supported,
            "unsupported_metrics": unsupported,
            "ble_service_uuids": [],
            "requires_companion_app": False,
            "companion_apps": list(prof.companion_apps) if prof else [],
            "oauth_required": True,
            "oauth_configured": False,
            "integration_notes": (
                prof.limitations
                if prof
                else (
                    "Official partner OAuth2 API required. Proprietary manufacturers without public APIs "
                    "(e.g., ICE, boAt, Noise, Fire-Boltt) are not supported over direct cloud sync."
                )
            ),
        }


class AdapterRegistry:
    """Central registry of supported transport adapters and manufacturer compatibility profiles."""

    _adapters: Dict[str, DeviceAdapter] = {
        "ble": BleGattAdapter(),
        "health_connect": HealthConnectAdapter(),
        "healthkit": HealthKitAdapter(),
        "manufacturer_api": ManufacturerCloudAdapter(),
    }

    @classmethod
    def get_adapter(cls, route: str) -> Optional[DeviceAdapter]:
        return cls._adapters.get(route)

    @classmethod
    def list_adapters(cls) -> List[Dict[str, Any]]:
        return [
            {"route": r, "display_name": adapter.display_name}
            for r, adapter in cls._adapters.items()
        ]

    @classmethod
    def match_brand_profile(
        cls,
        brand: Optional[str],
        model: Optional[str] = None,
        route: Optional[str] = None,
        platform: Optional[str] = None,
    ) -> Optional[BrandIntegrationProfile]:
        if not brand:
            return None
        b_norm = brand.strip().lower()
        m_norm = (model or "").strip().lower()
        candidates = [
            p
            for p in BRAND_PROFILES
            if p.brand.lower() == b_norm or b_norm in p.brand.lower() or p.brand.lower() in b_norm
        ]
        if route:
            route_filtered = [p for p in candidates if p.route == route]
            if route_filtered:
                candidates = route_filtered
        if platform:
            plat_filtered = [p for p in candidates if p.platform in (platform, "universal", "cloud")]
            if plat_filtered:
                candidates = plat_filtered
        if not candidates:
            return None
        if m_norm:
            for p in candidates:
                if any(m_norm in known.lower() or known.lower() in m_norm for known in p.models):
                    return p
        return candidates[0]

    @classmethod
    def resolve_capabilities(
        cls,
        route: str,
        brand: Optional[str] = None,
        model: Optional[str] = None,
        registry_metrics: Optional[List[str]] = None,
        ble_services: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        adapter = cls.get_adapter(route)
        if not adapter:
            return {
                "route": route,
                "adapter": "Unsupported Route",
                "supported_metrics": [],
                "unsupported_metrics": list(ALL_CANONICAL_METRICS),
                "ble_service_uuids": [],
                "requires_companion_app": False,
                "companion_apps": [],
                "integration_notes": f"Route '{route}' is not a supported integration transport.",
            }
        return adapter.describe_capabilities(
            brand=brand,
            model=model,
            registry_metrics=registry_metrics,
            ble_services=ble_services,
        )

    @classmethod
    def list_brand_profiles(cls) -> List[Dict[str, Any]]:
        return [
            {
                "brand": p.brand,
                "models": list(p.models),
                "platform": p.platform,
                "route": p.route,
                "support_level": p.support_level,
                "supported_metrics": list(p.supported_metrics),
                "unsupported_metrics": [m for m in ALL_CANONICAL_METRICS if m not in p.supported_metrics],
                "companion_apps": list(p.companion_apps),
                "ble_services": list(p.ble_services),
                "requires_companion_app": p.requires_companion_app,
                "limitations": p.limitations,
                "evidence": p.evidence,
            }
            for p in BRAND_PROFILES
        ]
