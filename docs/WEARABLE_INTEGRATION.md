# Wearable & Smartwatch Integration Specification
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-WEAR-001  
**Scope Items:** W001–W018, R014

---

## 1. Multi-Brand Integration Philosophy

No universal compatibility is claimed or assumed. Consumer wearables operate with diverse sensor qualities, companion app synchronization rules, proprietary Bluetooth protocols, and operating system permission models. Support is validated and documented per specific device model in the `device_registry`.

### 1.1 Ingestion Pathways

```mermaid
flowchart TD
    subgraph Device["Smartwatch / Wearable Device"]
        S_HC["Wear OS / Partner Watches"]
        S_HK["Apple Watch"]
        S_BLE["Standard BLE Cuffs / Sensors"]
        S_CLOUD["Cloud-Synced Wearables"]
    end

    subgraph Phone["Mobile Application (Reader)"]
        APP_HC["Health Connect API (Android Jetpack)"]
        APP_HK["HealthKit Framework (iOS)"]
        APP_BLE["Native BLE GATT Reader"]
        QUEUE["Encrypted Local SQLite Queue"]
    end

    subgraph Backend["Central Backend"]
        SYNC_API["POST /api/v1/sync/batches"]
        DEDUPE["Duplicate Prevention & Priority Engine"]
        INGEST["health_readings Store"]
    end

    S_HC --> APP_HC
    S_HK --> APP_HK
    S_BLE --> APP_BLE
    APP_HC --> QUEUE
    APP_HK --> QUEUE
    APP_BLE --> QUEUE
    QUEUE --> SYNC_API
    SYNC_API --> DEDUPE
    DEDUPE --> INGEST
    S_CLOUD -.->|Approved Partner APIs| Backend
```

1. **Android Health Connect (W003):** Primary route for Android devices. Reads from on-device local health store using granular read permissions (`BloodPressureRecord`, `HeartRateRecord`, `OxygenSaturationRecord`, `BodyTemperatureRecord`, `BloodGlucoseRecord`, `StepsRecord`, `SleepSessionRecord`).
2. **Apple HealthKit (W004):** Primary route for Apple Watch and iOS companion apps.
3. **Standard Bluetooth Low Energy (W002):** For standalone medical sensors exposing standard Bluetooth SIG GATT profiles (Heart Rate Service `0x180D`, Blood Pressure Service `0x1810`, Pulse Oximeter `0x1822`, Health Thermometer `0x1809`, Glucose `0x1808`).
4. **Manufacturer Cloud APIs (W005):** Restricted to officially partnered vendors with secure OAuth 2.0 credential management.

---

## 2. Ingestion & Deduplication Rules (W013)

When syncing readings:
- Every record is hashed by `(user_id, metric_code, source_type, source_record_id)`.
- Re-syncing the same data returns an HTTP 200 with an incremented `duplicates` count and zero record distortion.
- If overlapping readings arrive from multiple devices (e.g. phone step tracker and smartwatch), the device with lower `priority` value (highest precedence) in the user's `devices` configuration is preserved.
- Manual entries (`source_type = 'manual'`) are never overwritten by automated device syncs.

