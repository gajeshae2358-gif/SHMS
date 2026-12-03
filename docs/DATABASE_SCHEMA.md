# Database Schema & Entity Specification
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-DB-001  
**Database Engine:** PostgreSQL 16 (with `pgvector` for approved health content)

---

## 1. Schema Overview

The database contains 36 normalized entities grouped across functional healthcare domains.

### 1.1 Identity, RBAC & Consent
- `users`: Core identity (UUID PK, phone E.164, email citext, password Argon2id hash, status, failed logins, lockouts).
- `user_profiles`: Demographic & clinical context (full name, DOB, sex, height, weight, encrypted `declared_context` JSONB for allergies/conditions).
- `user_roles`: RBAC assignments (`primary_user`, `family_member`, `caregiver`, `administrator`, `healthcare_professional`).
- `consents`: Append-only consent ledger (`purpose`, `policy_version`, `granted`, `recorded_at`, `source`).
- `sessions`: Refresh token rotation with family reuse detection (`refresh_hash`, `family_id`, `expires_at`, `revoked_at`).
- `user_settings`: User preferences (`language`, `theme`, `font_scale`, `high_contrast`, `simple_mode`, `quiet_hours`, `units`).
- `app_installations`: Device push tokens for mobile push notifications.

### 1.2 Health Monitoring & Analytics
- `metric_types`: Catalogue of vital signs (`bp`, `heart_rate`, `spo2`, `body_temp`, `glucose`, `steps`, `sleep`, `respiratory_rate`), canonical units, schemas, and plausibility ranges.
- `health_readings`: Partitioned monthly by `measured_at`. Stores `value_num`, `value_json`, `unit`, `source_type` (`manual`, `device`, `import`, `estimated`), `device_id`, `source_record_id`, `origin_app`, `quality`, and `entered_by`. Unique index on `(user_id, metric_code, source_type, source_record_id)` prevents sync duplication.
- `reading_aggregates`: Precomputed daily rollups (`day`, `n`, `min_v`, `max_v`, `avg_v`, `last_at`) to enable fast rendering of historical charts and reports.
- `reference_rules`: Versioned, clinician-approved threshold evaluation rules (`metric_code`, `version`, `definition` JSONB, `approved_by`, `approved_at`, `active`).
- `alerts`: Attention flags triggered by rule breaches (`reading_id`, `rule_id`, `status` [open, acknowledged, snoozed, closed], `acknowledged_at`).

### 1.3 Wearable & Device Integration
- `device_registry`: Pre-verified compatibility matrix by `brand`, `model`, `platform`, `route` (`health_connect`, `healthkit`, `ble`, `manufacturer_api`), `support_level`, `metrics` array, and `evidence`.
- `devices`: User-registered devices (`display_name`, `route`, `priority`, `status`, `last_sync_at`, `external_ref`).
- `device_connections`: Per-metric permission grants for a device (`metric_code`, `granted`, `token_ref`).
- `sync_runs`: Audit log of sync executions (`trigger`, `started_at`, `finished_at`, `accepted`, `duplicates`, `rejected`, `error_code`, `idempotency_key`).

### 1.4 Medication Management
- `medications`: Prescription entry (`name`, `strength_text`, `form`, `quantity_on_hand`, `start_date`, `end_date`, `active`).
- `medication_schedules`: Recurrence details (`times_local` time[], `days_of_week` smallint[], `tz`, `grace_minutes`).
- `dose_events`: Individual dose records (`due_at`, `status` [pending, taken, skipped, missed], `acted_at`, `reason`).

### 1.5 Nutrition & Meals
- `food_catalog`: Reference database of foods and nutrients per 100g (Tamil & English names, `per_100g` kcal, protein, fiber, carbs, fat, sodium, optional vector embeddings).
- `meals`: User meal log (`eaten_at`, `meal_type`, `image_key`, `status`, `total_estimate` JSONB).
- `meal_items`: Individual detected food items (`label`, `grams`, `recognition_confidence`, `portion_confidence`, `user_corrected`, `nutrients` JSONB).
- `user_goals`: User nutritional and step targets (`goals` JSONB).

### 1.6 AI Health Assistant
- `ai_conversations`: Chat sessions (`user_id`, `subject_user_id`, `language`, `started_at`).
- `ai_messages`: Messages with grounded data references (`role`, encrypted `content`, `data_refs` JSONB, `safety_outcome`, `model`).
- `content_documents`: Curated clinician-reviewed educational library with pgvector embeddings for RAG.

### 1.7 Emergency SOS & Family Sharing
- `emergency_contacts`: Verified contacts (`name`, `phone_e164`, `relationship`, `priority`, `linked_user_id`).
- `sos_events`: Triggered emergencies (`triggered_at`, `status`, `lat`, `lng`, `location_age_s`, `accuracy_m`, `cancelled_at`).
- `sos_deliveries`: Delivery tracking per channel (`contact_id`, `channel` [push, sms, voice], `status`, `attempts`, `acknowledged_at`).
- `family_links`: Linking between account owner and family/caregiver (`owner_id`, `member_id`, `member_role`, `status`).
- `link_permissions`: Granular scope per link (`category` [vitals, medication, nutrition, reports, sos_alerts, ai_summary], `allowed`).

### 1.8 Reports & Audit Logging
- `reports`: Daily/weekly/monthly health reports (`kind`, `period_start`, `period_end`, `file_key`, `completeness`).
- `report_shares`: Expiring, revocable links (`token_hash`, `expires_at`, `revoked_at`, `access_count`).
- `notifications`: In-app notification center (`type`, `payload` JSONB, `created_at`, `read_at`).
- `notification_deliveries`: Channel delivery status and retries.
- `audit_logs`: Append-only audit trail (`actor_id`, `subject_id`, `action`, `detail` JSONB with no raw vitals, `at`, `ip`).

