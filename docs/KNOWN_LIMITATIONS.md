# Known Limitations & External Blockers
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-LIM-001

---

## 1. External & Platform Limitations

1. **Smartwatch Background Syncing:**
   - Both Android and iOS operating systems restrict high-frequency background execution to preserve battery life. Android Health Connect synchronization depends on OS job schedulers and manufacturer power management. Apple HealthKit background delivery is governed by iOS scheduling budgets.
2. **SMS Dispatch Permissions:**
   - On iOS, third-party applications cannot silently dispatch SMS messages. Therefore, client-side offline SOS relies on triggering the system telephony dialler (`tel:112`) or opening the prefilled SMS composer. In online mode, the backend dispatches SMS via a verified gateway.
3. **Food Recognition & Nutrition Uncertainty:**
   - Computer vision estimation of mixed cooked regional dishes (e.g. South Indian sambar, curries, kootu) has inherent variance in liquid density and hidden oil/butter/ghee. All calculations are clearly labelled as **"Estimated"**, and the user is provided interactive portion and ingredient override sliders.
4. **Tamil Voice STT/TTS Providers:**
   - Commercial speech services vary in dialect fidelity for regional colloquial Tamil. The architecture abstracts speech services behind an internal adapter, allowing switching between cloud providers (Google Cloud Speech, Azure) and on-device Web Speech API fallbacks.

---

## 2. Deferred Requirements (Future Scope)

As mandated by the PRD, the following 4 requirements remain strictly classified as **Future Scope** and are not included in the current MVP/Phase 2 build:
- **R053: Advanced Wearable Integration:** Specialised hardware drivers for medical-grade continuous glucose monitors (CGM) and real-time 12-lead ECG.
- **R054: Doctor Portal:** Dedicated medical clinician web portal requiring hospital SSO, institutional credentialing, and clinician annotation workflows (interim: R035 secure expiring PDF link sharing).
- **R055: FHIR Medical Record Integration:** Direct bidirectional HL7 FHIR electronic health record sync with hospital EHR systems.
- **R056: Advanced Predictive Health Analytics:** Longitudinal statistical deterioration modeling under formal clinical governance.

