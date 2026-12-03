# Security, Privacy & Data Governance Specification
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-SEC-001  
**Standards Compliance:** OWASP MASVS, DPDP Act (India) 2023 Principles, Principle of Least Privilege

---

## 1. Threat Mitigation & Defensive Architecture

| Threat Category | Specific Threat | System Mitigation |
|---|---|---|
| **Identity & Authentication** | Credential stuffing, brute force, token hijacking | Argon2id hashing with per-user salt; progressive lockout after 5 failed attempts; 15-minute access JWTs; rotating refresh tokens with family reuse detection; secure HTTP-only cookies on web and OS Keychain/Keystore on mobile. |
| **Broken Access Control** | Cross-user data leakage, vertical privilege escalation | Subject-scoped authorization checks on every endpoint; PostgreSQL Row-Level Security (RLS) as defense in depth; caregiver access strictly restricted by active category permissions (`vitals`, `medication`, `nutrition`, `reports`, `sos_alerts`, `ai_summary`). |
| **Data Leakage in Transit & Logs** | Interception, sensitive health records in system logs | TLS 1.3 encryption with HSTS; strict log filtering: passwords, tokens, API secrets, and raw health values are stripped before writing to log streams. |
| **Data at Rest & Backups** | Database dump compromise | Sensitive profile fields (`declared_context`), external auth tokens, and AI message contents are encrypted at application level using AES-256-GCM; database snapshots and S3 buckets are encrypted with managed KMS keys. |
| **Data Minimization & User Rights** | Non-compliance with privacy regulations (DPDP / GDPR) | Purpose-specific append-only consent ledger (`consents`); self-service JSON data export; account deletion request with 30-day grace period and automated cascade purge. |
| **AI Prompt Injection** | Leaking system prompts or attempting unauthorized queries | System instructions stored in immutable server-side configs; retrieval queries accept no raw model strings for SQL generation; output validators check for medical diagnosis and prescription breaches. |

---

## 2. Caregiver Authorization Workflow

1. Data Owner generates an invitation (`POST /api/v1/family/invitations`) specifying the recipient's contact and authorized categories.
2. The recipient accepts via an expiring single-use token (`POST /api/v1/family/invitations/{token}/accept`).
3. The server assigns the `caregiver` role to the member and establishes a link in `family_links`.
4. Permissions in `link_permissions` govern API access: when a caregiver queries a linked patient's vitals (`GET /api/v1/health/readings?subject_id=<id>`), the backend verifies the active link before returning rows.
5. The Data Owner may revoke access at any moment with immediate effect.

