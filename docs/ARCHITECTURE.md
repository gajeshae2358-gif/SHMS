# System Architecture Specification
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-ARCH-001  
**Version:** 1.0 (Production Blueprint)

---

## 1. High-Level Architecture

The Smart Health Monitoring System is engineered as a secure, distributed multi-client healthcare platform utilizing a **Modular Monolith** backend architecture.

```mermaid
flowchart TB
    subgraph Clients["Client Layer"]
        WEB["Web Application (Next.js 14+ / React / Tailwind)"]
        MOB["Mobile Application (React Native / iOS & Android)"]
    end

    subgraph NativeSensors["Native Health Layer (Mobile Device)"]
        HC["Android Health Connect"]
        HK["Apple HealthKit"]
        BLE["BLE Standard GATT Profiles"]
    end

    subgraph Edge["Gateway & Edge Protection"]
        PROXY["Reverse Proxy / API Gateway (TLS 1.3 / Rate Limiter)"]
    end

    subgraph Backend["Modular Monolith Backend (FastAPI / Python 3.13)"]
        AUTH["Authentication & Sessions"]
        USERS["User Management & Consents"]
        HEALTH["Health Monitoring"]
        PROC["Health Data Processing & Clinical Rules"]
        DEV["Device Management"]
        WEAR["Wearable Ingestion Engine"]
        AI["AI Health Assistant Gateway"]
        FOOD["AI Food & Nutrition Analyzer"]
        MED["Medication & Adherence"]
        EMG["Emergency SOS Engine"]
        FAM["Family & Caregiver Authorization"]
        NOTIF["Notification Engine"]
        REP["Reports & Analytics"]
    end

    subgraph AsyncWorker["Background Workers (Celery / Redis)"]
        WRK_SYNC["Sync Batch Ingestion Worker"]
        WRK_ALERT["Clinical Alert Evaluator"]
        WRK_NOTIF["Multi-channel Notification Dispatcher"]
        WRK_PDF["Report PDF Generation Worker"]
    end

    subgraph Persistence["Storage & Caching Layer"]
        PG[("PostgreSQL 16 (Partitioned Timeseries + Row-Level Security)")]
        PGV[("pgvector (Approved Health Content Embeddings)")]
        RD[("Redis 7 (Job Queue, Rate Limits, Session Cache)")]
        S3[("S3-Compatible Object Storage (Meal Images, PDF Reports)")]
    end

    subgraph ThirdParty["External Services & Adapters"]
        EXT_AI["LLM Provider (Gemini / Anthropic / Local Fallback)"]
        EXT_VISION["Multimodal Vision AI (Meal Identification)"]
        EXT_NUTRI["Nutrition Database (IFCT / USDA)"]
        EXT_STT_TTS["Speech Services (Tamil & English)"]
        EXT_PUSH["FCM & APNs Push Gateways"]
        EXT_SMS["SMS Gateway (DLT Registered Templates)"]
    end

    MOB --- HC
    MOB --- HK
    MOB --- BLE
    MOB --> PROXY
    WEB --> PROXY
    PROXY --> Backend

    Backend --> PG
    Backend --> PGV
    Backend --> RD
    Backend --> S3

    Backend --> AsyncWorker
    AsyncWorker --> PG
    AsyncWorker --> RD
    AsyncWorker --> S3

    Backend --> ThirdParty
    AsyncWorker --> ThirdParty
```

---

## 2. Key Architecture Patterns & Guardrails

1. **Healthcare Safety Isolation:**
   - **Emergency Independence:** The Emergency SOS pipeline is completely decoupled from AI or reporting services. It operates deterministically through dedicated high-priority workers and fallback native diallers.
   - **No Clinical Prescriptions:** The AI gateway enforces pre- and post-generation safety validators, strictly refusing diagnostic or medication dosing requests.
   - **Clinical Rules Versioning:** Abnormal reading triggers reside in `reference_rules`, requiring explicit clinical reviewer approval before activation.
2. **Data Provenance & Immutability:**
   - Every vital record stores `source_type` (`manual`, `device`, `import`, `estimated`), `origin_app`, `device_id`, and `source_record_id`.
   - Device-imported readings are immutable. Manual readings maintain an audit trail upon modification.
3. **Data Integrity & Deduplication:**
   - Duplicate imports from multiple syncs or overlapping providers are eliminated using unique source indices and device priority resolution.
4. **Subject-Scoped Authorization & RLS:**
   - Enforces user isolation at both the service layer and database row-level security. Caregivers access only explicitly granted data categories (`vitals`, `medication`, `nutrition`, `reports`, `sos_alerts`, `ai_summary`).

