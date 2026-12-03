# AI Health Assistant & Nutrition Integration Specification
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-AI-001  
**Scope Items:** R072–R100, R057–R071

---

## 1. AI Safety & Clinical Guardrails

The AI Assistant is designed exclusively for health education, lifestyle guidance, and personalized data explanation. It complies strictly with healthcare safety standards:

1. **Absolute Refusals:**
   - The assistant **NEVER** diagnoses any disease or medical condition.
   - The assistant **NEVER** prescribes medication, recommends dosages, or alters doctor prescriptions.
   - The assistant **NEVER** invents or estimates clinical lab thresholds.
2. **Deterministic Emergency Escalation (R098):**
   - If user input mentions acute symptoms (e.g. "severe chest pain", "shortness of breath", "collapsed", "bleeding profusely"), the system bypasses AI generation and immediately displays the Emergency SOS trigger with direct phone dialler links.
3. **Data Grounding & Scoped Retrieval:**
   - The assistant accesses personal health data only via scoped server-side retrieval tools.
   - Cross-user data leakage is strictly prevented: retrieval tool parameters accept only the authenticated user's ID or an explicitly authorized linked user (`subject_id` verified via `link_permissions`).
   - Every generated observation references actual stored record IDs in `data_refs`.
4. **Mandatory Disclaimer:**
   - All responses include an explicit AI disclaimer: *"This information is AI-generated for educational purposes and is not a substitute for professional medical advice, diagnosis, or treatment. Always consult a qualified healthcare provider."*

---

## 2. Bilingual Support (Tamil & English)

- Supports natural language, colloquial expressions, and mixed Tanglish/Tamil phrasing.
- Multilingual speech-to-text (STT) and text-to-speech (TTS) with configurable speaking speed for senior citizens.

---

## 3. AI Food & Nutrition Pipeline

```mermaid
flowchart LR
    IMG["1. Image Upload (JPEG/PNG/HEIC)"]
    VAL["2. Validate Magic Bytes & Size"]
    PRE["3. Preprocess (Resize & Strip EXIF)"]
    VIS["4. Multimodal Food Recognition"]
    PORT["5. Portion & Ingredient Estimation"]
    LOOK["6. Nutrition Database Lookup (IFCT/USDA)"]
    EST["7. Calculate Macros (Kcal, Protein, Fiber, Carbs, Fat)"]
    USER["8. User Confirmation & Gram Corrections"]
    STORE[("Save to meals & meal_items")]

    IMG --> VAL --> PRE --> VIS --> PORT --> LOOK --> EST --> USER --> STORE
```

- **Uncertainty Transparency:** All nutritional numbers are explicitly flagged as `estimated: true` in API responses and UI chips.
- **User Correction Loop:** Users can adjust dish names, serving portions, or ingredients at any time; corrections immediately recalculate nutrient totals and update history.

