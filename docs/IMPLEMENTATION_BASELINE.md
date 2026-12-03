# Implementation Baseline & Source Analysis
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-BASELINE-001  
**Source Baseline:** PRD-SHMS-001 (v0.1) & TRD-SHMS-001 (v0.1)  
**Target Scope:** 118 Total Scope Items (R001–R100 and W001–W018)  
**Authoritative Date:** November 2026

---

## 1. Executive Summary & Objective

The mission is the complete autonomous end-to-end engineering and implementation of the **AI-Powered Smart Health Monitoring System with Personal AI Health Assistant, Nutrition Intelligence, and Smartwatch Integration**.

This application provides:
- Personal health measurement tracking with source provenance (manual entry vs. connected device vs. estimated).
- Multi-brand smartwatch and health platform integration (Android Health Connect, Apple HealthKit, Standard BLE profiles).
- Clinician-approved rule-based vital sign analysis and abnormal reading detection.
- Safe, grounded AI Personal Health Assistant with strict guardrails (no diagnosing, prescribing, or dosing) supporting English and Tamil (text and voice).
- AI Food and Nutrition Analyzer with food recognition, portion estimation, nutrition calculation, and user corrections.
- Medication management, reliable reminder workflows, adherence tracking, and refill estimations.
- One-tap Emergency SOS with location sharing, independent of AI availability.
- Granular consent-based family and caregiver sharing.
- Comprehensive health reports, trends, and PDF exports.
- Senior citizen-friendly, accessible UI/UX following the dark futuristic aesthetic with high contrast and bilingual support.

---

## 2. Requirements & Release Classification Breakdown

Total identified requirements: **118**
- **MVP (59 Requirements):** Foundational platform, security, vital monitoring, manual/device sync basics, core medication, SOS emergency, family linking basics, bilingual en/ta text, and safe AI chat.
- **Phase 2 (41 Requirements):** Sleep tracking, trend analytics, food image scanning & nutrition calculations, voice STT/TTS in Tamil & English, doctor PDF sharing, multiple patient switching, and background sync.
- **Phase 3 (14 Requirements):** Nutritional benefits, personalized food suggestions, meal planning, wellness recommendations, and advanced family queries.
- **Future Scope (4 Requirements):** R053 (Advanced Wearable/ECG/CGM), R054 (Doctor Portal), R055 (FHIR Interoperability), R056 (Predictive Analytics). Stays strictly deferred.

### 2.1 Release Distribution Summary
| Category | Requirement IDs | Count |
|---|---|---|
| **MVP** | R001–R011, R013–R016, R020–R027, R029, R031–R033, R036–R037, R040–R043, R045–R046, R049–R052, R072–R073, R076–R077, R080, R098, W001–W004, W006–W009, W012–W013, W015–W018 | **59** |
| **Phase 2** | R012, R017–R019, R028, R030, R034–R035, R038–R039, R044, R047–R048, R057–R064, R066, R069–R070, R074–R075, R078–R079, R083–R087, R088–R089, R097, R099, W005, W010–W011, W014 | **41** |
| **Phase 3** | R065, R067–R068, R071, R081–R082, R090–R096, R100 | **14** |
| **Future** | R053, R054, R055, R056 | **4** |
| **Total** | | **118** |

---

## 3. Core Architecture Decisions & System Boundaries

### 3.1 Architectural Principles
1. **Modular Monolith Backend (FastAPI):**
   - 13 Domain Modules: Auth, Users, Health Monitoring, Health Processing, Device Management, Wearable Integration, AI Assistant, Food & Nutrition, Medication, Emergency, Family & Caregiver, Notifications, Reports & Analytics.
   - Domain encapsulation: modules interact via service interfaces and domain events, never direct cross-table querying.
   - Asynchronous worker for long-running jobs (data sync, report PDF rendering, alerts dispatch, scheduled reminders).
2. **PostgreSQL 16 + pgvector:**
   - Single system of record.
   - Time-series `health_readings` partitioned monthly with `(user_id, metric_code, measured_at desc)` indexing.
   - Row-Level Security (RLS) and subject-scoped authorization enforcing user ownership and consented caregiver access.
3. **Frontend (Web & Mobile):**
   - Web: Next.js App Router, React, TypeScript, Tailwind CSS, Lucide icons, accessible Radix UI primitives, Recharts/ECharts.
   - Mobile: React Native with native bridge interfaces for Android Health Connect and Apple HealthKit.
   - Shared design tokens, bilingual i18n catalogues (`en`, `ta`), and validation models.
4. **Healthcare Safety & Independence Rules:**
   - AI assistant NEVER diagnoses, prescribes, or calculates drug doses.
   - Emergency SOS has ZERO runtime dependency on AI models or internet connectivity when triggering local dialler/SMS fallback.
   - Vital alert rules are deterministic, clinician-approved, and versioned in `reference_rules`.

---

## 4. UI/UX Visual Direction & Design Tokens

Derived from the primary reference specifications:
- **Backgrounds:** Deep charcoal & near-black (`#0A0E19`, surface `#101728`).
- **Primary Accent:** Vibrant glowing orange / warm amber (`#FF7A1A`).
- **Metric Palette:**
  - Heart Rate: Coral/Red (`#FF4D6D`)
  - SpO2: Cyan/Blue (`#22D3EE`)
  - Body Temperature: Amber/Yellow (`#FFC247`)
  - Respiratory Rate: Violet/Purple (`#A78BFA`)
  - Blood Glucose: Emerald/Green (`#4ADE80`)
  - Steps & Activity: Sky Blue (`#5CA8FF`)
- **Visual Styling:** Glassmorphic cards (`rgba(255,255,255,0.06)` fill, `rgba(255,255,255,0.12)` border, `14px` blur), subtle orange gradient highlights, dark glass sidebar, clear typography (Manrope / Noto Sans Tamil), senior-friendly high-contrast and scalable typography.

---

## 5. Execution Roadmap & Stage Gates

- **Stage 0:** Source Analysis & Baseline Documentation *(Completed)*
- **Stage 1:** Monorepo Workspace, Architecture, Database Migrations & Foundations
- **Stage 2:** Core Platform: Authentication, RBAC, User Management & Consent
- **Stage 3:** Design System, Component Library & Reference Dark Dashboard
- **Stage 4:** MVP Health Features: Readings, Rules, Medication, SOS & Bilingual i18n
- **Stage 5:** Wearables MVP: Health Connect, HealthKit, BLE Adapters & Ingestion
- **Stage 6:** AI Health Assistant & Nutrition Intelligence with Safety Filters
- **Stage 7–8:** Phase 2 & 3 Modules (Trends, Reports PDF, Food Scanning, Voice)
- **Stage 9:** Document Future Deferrals (R053–R056)
- **Stage 10:** Comprehensive Testing, Security Audits, Traceability & Final Verification

