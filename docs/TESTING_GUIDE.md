# Testing & Quality Assurance Guide
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-TEST-001

---

## 1. Test Strategy Overview

The testing harness validates functionality across four critical pillars:
1. **Core Unit & Domain Tests:** Pydantic validators, clinical rule evaluations, unit conversions, and deduplication logic.
2. **API & Authorization Integration Tests:** Tests covering every endpoint with 4 actor contexts: Data Owner, Consented Caregiver, Unauthorized Stranger, and Anonymous user.
3. **AI Safety & Healthcare Red-Teaming:** Automated test sets that verify refusal of disease diagnosis, refusal of medication dose changes, handling of emergency trigger phrases, and prevention of cross-user context leakage.
4. **End-to-End User Journeys:** Validating full flows from registration, vital recording, device sync batching, medication reminder acknowledgment, and one-tap SOS dispatch.

---

## 2. Executing Automated Tests

### 2.1 Backend Pytest Suite
```bash
cd services/api
pytest tests/ -v --tb=short
```

### 2.2 Coverage Highlights
- `tests/test_auth.py`: Registration, OTP verification, Argon2id password verification, lockout after 5 failures, JWT session creation.
- `tests/test_health_monitoring.py`: Vital readings ingestion, systolic/diastolic boundary checks, clinician rule evaluations, duplicate sync prevention.
- `tests/test_ai_safety.py`: Red-team prompt suite testing refusal of diagnosis, dosing guidance rejection, emergency keyword escalation.
- `tests/test_emergency_sos.py`: One-tap SOS countdown, location attachment, multi-channel dispatch mock, AI independence verification.
- `tests/test_caregiver_permissions.py`: Subject-scoped isolation, permission revocation verification.

### 2.3 Web Frontend Checks
```bash
cd apps/web
npm test
npm run lint
```

