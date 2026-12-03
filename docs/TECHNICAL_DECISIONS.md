# Technical Decisions Record (TDR)
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-TDR-001

---

## 1. Confirmed Technical Decisions

1. **Modular Monolith Architecture over Microservices:**
   - *Rationale:* Eliminates network latency, distributed transaction failure modes, and distributed authorization overhead for sensitive health data while maintaining clean domain boundaries across the 13 backend modules.
2. **PostgreSQL as Unified System of Record with Timeseries Partitioning:**
   - *Rationale:* Consolidating relational entities (users, medications, consents) and time-series vital measurements into a single PostgreSQL engine ensures ACID transaction consistency, unified Row-Level Security, and simplified backups.
3. **Emergency SOS Independence from AI:**
   - *Rationale:* Safety-critical emergency assistance must never depend on the availability, latency, or probabilistic output of large language models. The SOS engine is deterministic and executes on high-priority queues.
4. **Bilingual Design System (Tamil & English):**
   - *Rationale:* Primary target users include elderly citizens in Tamil Nadu. The system natively supports localized text catalogues, font line-height scaling for Tamil script, and dual-language speech interfaces.
5. **Client-Side Platform Health Store Integration:**
   - *Rationale:* Android Health Connect and Apple HealthKit operate exclusively on-device. The mobile application reads permitted records and securely batches them to `/api/v1/sync/batches` with idempotency tokens.

---

## 2. Provisional Solutions for Open Decisions

| Decision Area | Selected Provisional Strategy | Configuration Variable |
|---|---|---|
| **AI LLM Gateway** | Provider-agnostic adapter supporting streaming, OpenAI/Gemini/Anthropic API shapes with an offline mock fallback for local dev. | `LLM_PROVIDER=mock\|gemini\|anthropic` |
| **Vision Food Recognition** | Multimodal image understanding pipeline mapped to Indian Food Composition Tables (IFCT) reference database with fallback to manual search. | `VISION_PROVIDER=mock\|gemini` |
| **Chart Visualization Engine** | Responsive SVG/Canvas rendering with accessible table toggle fallback. | Built into `TrendChart` component |
| **Local Database Support** | Dual support for PostgreSQL (production) and SQLite async (zero-dependency local test and rapid execution mode). | `DATABASE_URL` |

