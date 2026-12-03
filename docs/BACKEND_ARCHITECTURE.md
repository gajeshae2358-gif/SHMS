# Backend Architecture Specification
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-BE-001  
**Framework:** FastAPI (Python 3.13) + SQLAlchemy 2 + Pydantic v2 + Alembic

---

## 1. Domain Organization (Modular Monolith)

The backend is structured into 13 decoupled domain modules. Each module maintains its own router, service layer, data schemas, and repositories.

```
services/api/
  src/
    core/                    # Application configuration, DB engine, security, telemetry
      config.py              # Environment variables & runtime settings
      database.py            # Async engine, sessionmaker, base model
      security.py            # Argon2id password hashing, JWT creation & verification
      exceptions.py          # Unified exception handling and error envelope
      events.py              # In-process domain event dispatcher
    modules/
      auth/                  # Registration, OTP verification, login, refresh rotation
      users/                 # Profiles, user settings, consent tracking, data deletion
      health/                # Vitals CRUD, metric catalogue, manual entry, status checks
      health_processing/     # Deduplication, rule engine, daily aggregation, trends
      devices/               # Registered devices, status, priority, connection management
      wearable_sync/         # Batch ingestion from Health Connect / HealthKit / BLE
      ai_assistant/          # Grounded LLM orchestration, scoped retrieval, safety guards
      food_nutrition/        # Meal analysis, nutrition estimation, Indian food catalogue
      medication/            # Prescription schedules, doses taken/skipped, refills
      emergency/             # SOS triggers, location alerts, multi-channel dispatch
      family/                # Consented family linking, caregiver permissions, switchers
      notifications/         # In-app alerts, push, SMS templates
      reports/               # Daily, weekly, monthly summaries, PDF generator, sharing
    worker/                  # Background jobs (Celery / Redis tasks)
```

---

## 2. Cross-Cutting Concerns

### 2.1 Security & Authentication
- **Password Hashing:** Argon2id with unique salt per account.
- **Session Tokens:** Short-lived access JWTs (15 minutes) with rotating refresh tokens stored hashed in `sessions`. Replay detection revokes the entire token family.
- **Role-Based & Subject-Scoped Authorization:** All data access routes verify whether `request.state.user` owns the record OR is an approved caregiver whose `link_permissions` explicitly authorize that data category.

### 2.2 Response Envelopes & Error Normalization
- Standard Success:
  ```json
  {
    "data": { ... },
    "meta": { "timestamp": "2026-11-04T08:10:00Z", "version": "1.0" }
  }
  ```
- Standard Error:
  ```json
  {
    "error": {
      "code": "reading_invalid",
      "message": "Systolic value must be higher than diastolic.",
      "details": [{ "field": "value.systolic" }],
      "request_id": "req-98f2b"
    }
  }
  ```

### 2.3 Event-Driven Domain Integration
Modules communicate asynchronously via events (e.g. `reading_saved`, `sos_triggered`, `alert_created`, `dose_missed`) to ensure high decoupling and resilient offline-sync processing.

