# API Architecture & Endpoint Specification
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-API-001  
**Base URL:** `/api/v1`  
**Protocol:** REST over HTTPS, OpenAPI 3.1 Compliant

---

## 1. Authentication Endpoints (`/api/v1/auth`)

- `POST /auth/register`: Initiate registration with verified phone or email and consent.
- `POST /auth/verify-otp`: Validate 6-digit OTP code, finalize user account, issue initial tokens.
- `POST /auth/login`: Authenticate with password or OTP; returns `access_token` and rotating `refresh_token`.
- `POST /auth/refresh`: Rotate refresh token; revokes family if reuse detected.
- `POST /auth/logout`: Revoke active refresh token or all user sessions.
- `POST /auth/password/forgot` & `/auth/password/reset`: OTP-based password recovery.
- `POST /auth/mfa/enable`: Enable optional TOTP multi-factor verification.
- `GET /auth/sessions` & `DELETE /auth/sessions/{id}`: View and revoke active device sessions.

---

## 2. User & Settings Endpoints (`/api/v1/users`)

- `GET /users/me`: Current user account details.
- `PATCH /users/me`: Update contact details or default language.
- `GET /users/me/profile` & `PUT /users/me/profile`: Manage demographic and declared health context.
- `GET /users/me/settings` & `PATCH /users/me/settings`: Adjust theme (`dark`/`light`/`system`), font scale (`1.0`–`2.0`), high contrast, simple senior mode, and preferred units.
- `GET /users/me/consents` & `POST /users/me/consents`: View and revoke purpose-specific consents.
- `POST /users/me/data-export`: Request portable GDPR/DPDP-compliant data export archive.
- `DELETE /users/me`: Request account deletion (initiates 30-day grace period).

---

## 3. Health Monitoring Endpoints (`/api/v1/health`)

- `GET /health/metrics`: Catalogue of supported vital signs and canonical units.
- `GET /health/readings`: List readings with filters (`metric`, `from`, `to`, `source`, `subject_id`) and cursor pagination.
- `POST /health/readings`: Record manual reading with timestamp, unit, and validation.
- `GET /health/readings/{id}`: Get single reading with source metadata and rule status.
- `PATCH /health/readings/{id}` & `DELETE /health/readings/{id}`: Edit or delete manual entries (audited).
- `GET /health/summary/daily`: Daily summary with latest measurements, medication progress, and alerts.
- `GET /health/trends`: Computed trend aggregates (7-day, 30-day, 90-day averages, min, max, direction).
- `GET /health/alerts`: List abnormal reading alerts.
- `POST /health/alerts/{id}/acknowledge`: Acknowledge or snooze an alert.
- `GET /health/rules`: List versioned, clinician-approved reference rules.

---

## 4. Wearable Integration & Devices (`/api/v1/devices` & `/api/v1/sync`)

- `GET /devices/registry/check`: Verify smartwatch compatibility against published registry.
- `POST /devices/registry/requests`: Submit unlisted model for compatibility verification.
- `GET /devices` & `POST /devices/connect`: List paired devices or register a new device/source.
- `GET /devices/{id}` & `PATCH /devices/{id}`: View device sync status or adjust priority.
- `DELETE /devices/{id}`: Disconnect device and optionally purge imported data.
- `GET /devices/{id}/permissions` & `PUT /devices/{id}/permissions`: Granular per-metric data permission toggles.
- `POST /devices/{id}/sync`: Request on-demand manual synchronization.
- `GET /devices/{id}/sync-runs`: View historical sync logs and error codes.
- `POST /sync/batches`: Ingest batch of readings read on phone (Health Connect / HealthKit / BLE) with `Idempotency-Key`.

---

## 5. Medication Management (`/api/v1/medications`)

- `GET /medications` & `POST /medications`: View and schedule medications.
- `GET /medications/{id}`, `PATCH /medications/{id}`, `DELETE /medications/{id}`: Medication schedule management.
- `GET /medications/doses`: Get daily doses with current status (`pending`, `taken`, `skipped`, `missed`).
- `POST /medications/doses/{id}/status`: Mark dose as taken or skipped with optional reason.
- `GET /medications/adherence`: Adherence summary rate over 7, 30, or 90 days.
- `POST /medications/{id}/refill`: Log supply refill and recalculate run-out estimates.

---

## 6. AI Food & Nutrition Analyzer (`/api/v1/food`)

- `POST /food/analyze`: Upload meal image; returns recognized dishes, confidence, portions, and estimated nutrients.
- `GET /food/analyses/{id}`: Retrieve analysis details.
- `POST /food/meals`: Confirm and save meal into user log.
- `GET /food/meals` & `PATCH /food/meals/{id}`: View meal history and user corrections.
- `GET /food/nutrition/daily`: Aggregate daily calories, protein, fiber, carbs, and fat against goals.
- `GET /food/search`: Query reference food database (Indian dishes & IFCT foods in English/Tamil).
- `GET /food/goals` & `PUT /food/goals`: Configure personal nutrient and step targets.

---

## 7. AI Personal Health Assistant (`/api/v1/ai`)

- `POST /ai/chat`: Interactive grounded conversation with safety filtering and data citations.
- `GET /ai/conversations` & `GET /ai/conversations/{id}`: Conversation thread history.
- `DELETE /ai/conversations/{id}`: Delete chat history and purge associated context.
- `POST /ai/voice/transcribe`: Speech-to-text audio processing (Tamil and English).
- `POST /ai/voice/speak`: Text-to-speech audio generation with variable pace for seniors.
- `POST /ai/explain/readings/{id}`: Plain-language explanation of a specific vital reading.
- `POST /ai/feedback`: Submit user feedback on AI responses.

---

## 8. Emergency SOS Management (`/api/v1/emergency`)

- `GET /emergency/contacts` & `POST /emergency/contacts`: Manage emergency contacts.
- `PATCH /emergency/contacts/{id}` & `DELETE /emergency/contacts/{id}`: Reorder or delete contacts.
- `POST /emergency/sos`: Trigger emergency SOS with coordinates, accuracy, and dispatch alerts.
- `POST /emergency/sos/{id}/cancel`: Cancel SOS within the safety countdown window.
- `POST /emergency/sos/{id}/location`: Stream updated live location during active emergency.
- `POST /emergency/sos/{id}/acknowledge`: Contact or caregiver acknowledgment of alert.
- `GET /emergency/sos`: Historical log of emergency events.

---

## 9. Family & Caregiver Sharing (`/api/v1/family`)

- `POST /family/invitations`: Invite a family member or caregiver with specific role and category permissions.
- `POST /family/invitations/{token}/accept`: Accept invite and establish link.
- `GET /family/links`: View connected relationships.
- `DELETE /family/links/{id}`: Instantly revoke link and terminate access.
- `GET /family/links/{id}/permissions` & `PUT /family/links/{id}/permissions`: Adjust category permissions.
- `GET /family/overview`: Dashboard summary of all linked family members for rapid wellness checks.

---

## 10. Reports, Notifications & System Operations

- `GET /reports` & `POST /reports`: Generate daily, weekly, and monthly health reports.
- `GET /reports/{id}/download`: Download generated PDF summary report.
- `POST /reports/{id}/shares`: Generate secure, time-limited, revocable sharing link for doctors.
- `GET /notifications`: Retrieve unread and historical notifications.
- `POST /notifications/{id}/read` & `/notifications/read-all`: Mark alerts read.
- `GET /healthz` & `GET /readyz`: Platform liveness and dependency readiness probes.

