# AI-Powered Smart Health Monitoring System
**With Personal AI Health Assistant, Nutrition Intelligence & Smartwatch Integration**

[![Architecture: Modular Monolith](https://img.shields.io/badge/Architecture-Modular%20Monolith-orange.svg)](#)
[![Backend: FastAPI / Python 3.13](https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.13-blue.svg)](#)
[![Frontend: Next.js 14+ / React / Tailwind](https://img.shields.io/badge/Frontend-Next.js%2014+%20%7C%20Tailwind%20CSS-black.svg)](#)
[![Mobile: React Native / Health Connect & HealthKit](https://img.shields.io/badge/Mobile-React%20Native%20%7C%20HealthKit%20%7C%20Health%20Connect-green.svg)](#)
[![Database: PostgreSQL 16 / SQLite](https://img.shields.io/badge/Database-PostgreSQL%2016%20%7C%20SQLite-indigo.svg)](#)
[![Languages: English & Tamil](https://img.shields.io/badge/i18n-English%20%7C%20Tamil-red.svg)](#)

---

## 🏥 Product Overview

The **Smart Health Monitoring System** is a unified, accessible, and secure digital healthcare ecosystem designed for individuals, senior citizens, families, and caregivers.

### Core Capabilities
- **Vital Signs Monitoring (MVP):** Blood Pressure, Heart Rate, SpO2, Temperature, Blood Glucose, Steps, and Sleep with source tracking (`manual`, `device`, `import`, `estimated`).
- **Clinician-Approved Rules & Alerts (MVP):** Deterministic evaluation of readings against approved normal/at-risk/critical limits.
- **Smartwatch & Platform Health Stores (MVP):** Ingestion from Android Health Connect, Apple HealthKit, and standard Bluetooth Low Energy (BLE) health profiles.
- **Safe AI Personal Health Assistant (MVP/Phase 2):** Bilingual (English & Tamil) conversational assistant with strict healthcare guardrails (no diagnosing, prescribing, or dosing) and grounded citations.
- **AI Food & Nutrition Intelligence (Phase 2):** Meal photo recognition, portion estimation, macro calculation (Kcal, Protein, Fiber, Carbs, Fat), and interactive user corrections.
- **Medication Management (MVP):** Prescription schedules, reliable reminders, adherence tracking, and refill prediction.
- **One-Tap Emergency SOS (MVP):** Emergency trigger with cancel countdown, live location sharing, and multi-channel dispatch independent of AI services.
- **Consented Family & Caregiver Sharing (MVP/Phase 2):** Granular category-level access control and multi-patient status switching.
- **Senior Citizen Accessibility (MVP):** High-contrast mode, scalable fonts, simple one-touch interface, and Tamil voice interaction.

---

## 📂 Project Structure

```
.
├── apps/
│   ├── web/                     # Next.js 14 Web Application
│   │   ├── src/
│   │   │   ├── app/             # App Router pages (Dashboard, Health, Food, AI, SOS, etc.)
│   │   │   ├── components/      # UI components & Design System widgets
│   │   │   ├── lib/             # API client, i18n, utilities
│   │   └── package.json
│   └── mobile/                  # React Native Mobile Application
│       ├── src/
│       │   ├── screens/         # Mobile screens (Dashboard, Vitals, Food, Assistant, SOS)
│       │   └── native-modules/  # Health Connect & HealthKit bridge interfaces
│       └── package.json
├── packages/
│   ├── design-tokens/           # Shared color palette, radii, typography, glassmorphism tokens
│   └── i18n/                    # Bilingual translations (English and Tamil catalogues)
├── services/
│   └── api/                     # FastAPI Modular Monolith (13 domain modules)
│       ├── src/
│       │   ├── core/            # Config, security, DB engine, error handling
│       │   ├── modules/         # Auth, Users, Health, AI, Food, Meds, SOS, Family, etc.
│       │   └── scripts/         # DB seed scripts & test fixtures
│       ├── tests/               # Pytest suite (Auth, Vitals, AI Safety, SOS, Caregiver RLS)
│       └── requirements.txt
├── docs/                        # 16 Complete Architecture & Specification Documents
├── docker-compose.yml
├── .env.example
└── README.md
```

---

## 🚀 Quick Start Guide

### 1. Backend Service
```bash
cd services/api
python -m venv venv
# Windows:
.\venv\Scripts\Activate.ps1
# Linux/macOS:
source venv/bin/activate

pip install -r requirements.txt
python -m src.scripts.seed
uvicorn src.main:app --port 8000 --reload
```
Swagger API Documentation: `http://localhost:8000/docs`

### 2. Web Application
```bash
cd apps/web
npm install
npm run dev
```
Web Application: `http://localhost:3000`

---

## 🧪 Running Automated Tests

```bash
cd services/api
pytest tests/ -v
```
All test suites run in sandbox mode, verifying:
- Authentication & Argon2id session security
- Vital sign ingestion, validation & duplicate prevention
- AI safety guardrails (diagnosis & dosing refusals)
- Emergency SOS dispatch and AI independence
- Consented caregiver subject-scoped isolation

