# Frontend Architecture Specification
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-FE-001  
**Platforms:** Web (Desktop/Tablet/Mobile Responsive) & Mobile (React Native / iOS & Android)

---

## 1. Frontend Principles & Technology Stack

The frontend architecture provides a seamless, unified, and accessible digital health experience across Web and Mobile applications sharing core design tokens, domain validation, and API contracts.

### 1.1 Web Stack
- **Framework:** Next.js 14+ (App Router) with React 18/19 and TypeScript.
- **Styling:** Tailwind CSS with CSS Variables mapped directly to Design Tokens.
- **Component Primitives:** Accessible Radix UI primitives & shadcn-style component architecture.
- **Icons:** Lucide React icons.
- **Data Fetching & Cache:** TanStack Query (React Query) for optimistic updates, automatic caching, and retry backoff.
- **Charting & Visualizations:** Responsive SVG/Canvas trend charts (Recharts & Apache ECharts compatible) with accessible tabular alternatives.

### 1.2 Mobile Stack
- **Framework:** React Native with TypeScript.
- **Native Health Modules:**
  - Android: Jetpack Health Connect API bridge (Kotlin).
  - iOS: HealthKit Framework bridge (Swift).
  - Bluetooth Low Energy: React Native BLE Manager for standard GATT health profiles.
- **Local Storage:** Encrypted SQLite / MMKV local offline write-queue for offline resilience.

---

## 2. Directory Structure

```
apps/
  web/
    src/
      app/                   # Next.js App Router (pages & layouts)
        (auth)/              # Login, register, OTP verification
        dashboard/           # Main executive dark health monitor dashboard
        health/              # Vital signs (BP, Heart Rate, SpO2, Temp, Glucose, Steps, Sleep)
        devices/             # Device registry, pairing, sync status
        assistant/           # Bilingual AI health assistant chat & voice interface
        food/                # Meal scanner, nutrient breakdown, macro targets
        medications/         # Drug schedules, daily checklists, refill tracker
        emergency/           # SOS trigger, emergency contacts, live location sharing
        family/              # Caregiver access, permissions, family member switcher
        reports/             # Weekly/monthly summaries, PDF export, doctor sharing
        settings/            # Language (Tamil/English), theme, senior high-contrast, font size
      components/            # UI components (atoms, molecules, domain organisms)
        ui/                  # Button, Card, Dialog, Badge, Input, Slider, Tabs
        health/              # MetricCard, TrendChart, VitalGauge, AbnormalBanner
        assistant/           # ChatWindow, VoiceRecorder, SafetyNotice
        emergency/           # SosButton, SosCountdownModal
      features/              # Hooks, client-side services, query keys
      lib/                   # API client, utility functions, i18n helper
  mobile/
    src/
      screens/               # Native screens mirroring web domains
      components/            # Native touch-optimized UI components
      native-modules/        # Native Kotlin & Swift interfaces
```

---

## 3. Design System & Theming

### 3.1 Color Palette
- **Background Base:** `#0A0E19` (Deep Charcoal Navy)
- **Card Surface:** `#101728` (Dark Slate Glass)
- **Card Border:** `rgba(255, 255, 255, 0.12)`
- **Glass Fill:** `rgba(255, 255, 255, 0.06)` with `14px` backdrop blur
- **Primary Accent:** `#FF7A1A` (Neon Amber / Orange Glow)
- **Vital Indicators:**
  - Heart Rate: `#FF4D6D`
  - SpO2: `#22D3EE`
  - Body Temperature: `#FFC247`
  - Respiratory Rate: `#A78BFA`
  - Blood Glucose: `#4ADE80`
  - Steps / Physical Activity: `#5CA8FF`
- **Status Badges:** Normal (`#3DD68C`), Attention/At Risk (`#FFC247`), Critical (`#FF5C6C`)

### 3.2 Accessibility & Senior Citizen Accommodations (R005, R045, R046)
- **Minimum Touch Targets:** 48x48dp standard; 56x56dp in Senior Citizen mode and SOS controls.
- **Dynamic Font Scaling:** Supports 100% to 200% text scale without clipping numerical health data.
- **High Contrast Theme:** Meets WCAG 2.2 AA (contrast ratio > 7:1 for text, 3:1 for graphical UI components).
- **Tamil & English Typography:** Dual-font stack featuring `Manrope` for Latin numerals and `Noto Sans Tamil` for Tamil script with +10% line-height spacing.

