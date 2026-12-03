import uuid
from datetime import datetime, timezone, date, time
from typing import Optional, List, Dict, Any
from sqlalchemy import (
    Column, String, Text, Boolean, Integer, Float, DateTime, Date, Time,
    ForeignKey, Index, UniqueConstraint, JSON
)
from sqlalchemy.orm import relationship
from src.core.database import Base

def generate_uuid() -> str:
    return str(uuid.uuid4())

def utc_now() -> datetime:
    return datetime.now(timezone.utc)

# -------------------------------------------------------------
# 1. Identity, Users, RBAC & Consent
# -------------------------------------------------------------
class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    phone_e164 = Column(String(32), unique=True, nullable=True)
    email = Column(String(255), unique=True, nullable=True)
    password_hash = Column(String(255), nullable=True)
    status = Column(String(32), nullable=False, default="active")  # pending, active, locked, deleted
    failed_logins = Column(Integer, nullable=False, default=0)
    locked_until = Column(DateTime(timezone=True), nullable=True)
    mfa_enabled = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    deleted_at = Column(DateTime(timezone=True), nullable=True)

    profile = relationship("UserProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    settings = relationship("UserSetting", back_populates="user", uselist=False, cascade="all, delete-orphan")
    roles = relationship("UserRole", back_populates="user", cascade="all, delete-orphan")
    consents = relationship("Consent", back_populates="user", cascade="all, delete-orphan")
    sessions = relationship("Session", back_populates="user", cascade="all, delete-orphan")
    readings = relationship("HealthReading", foreign_keys="[HealthReading.user_id]", back_populates="user", cascade="all, delete-orphan")
    devices = relationship("Device", back_populates="user", cascade="all, delete-orphan")
    medications = relationship("Medication", back_populates="user", cascade="all, delete-orphan")
    meals = relationship("Meal", back_populates="user", cascade="all, delete-orphan")
    emergency_contacts = relationship("EmergencyContact", foreign_keys="[EmergencyContact.user_id]", back_populates="user", cascade="all, delete-orphan")
    sos_events = relationship("SosEvent", back_populates="user", cascade="all, delete-orphan")
    notifications = relationship("Notification", back_populates="user", cascade="all, delete-orphan")
    reports = relationship("Report", back_populates="user", cascade="all, delete-orphan")

class UserProfile(Base):
    __tablename__ = "user_profiles"

    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name = Column(String(255), nullable=False)
    date_of_birth = Column(Date, nullable=True)
    sex = Column(String(32), nullable=True)  # female, male, other, unspecified
    height_cm = Column(Float, nullable=True)
    weight_kg = Column(Float, nullable=True)
    declared_context = Column(JSON, nullable=True)  # conditions, allergies, diet
    emergency_info = Column(JSON, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now)

    user = relationship("User", back_populates="profile")

class UserRole(Base):
    __tablename__ = "user_roles"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    role = Column(String(64), nullable=False)  # primary_user, family_member, caregiver, administrator, healthcare_professional
    granted_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

    user = relationship("User", back_populates="roles")
    __table_args__ = (UniqueConstraint("user_id", "role", name="uq_user_role"),)

class Consent(Base):
    __tablename__ = "consents"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    purpose = Column(String(64), nullable=False)  # health_data, location_sos, ai_processing, caregiver_share
    policy_version = Column(String(32), nullable=False, default="1.0")
    granted = Column(Boolean, nullable=False, default=True)
    recorded_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    source = Column(String(32), nullable=False, default="app")

    user = relationship("User", back_populates="consents")

class Session(Base):
    __tablename__ = "sessions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    refresh_hash = Column(String(255), unique=True, nullable=False)
    family_id = Column(String(36), nullable=False)
    user_agent = Column(String(255), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

    user = relationship("User", back_populates="sessions")
    __table_args__ = (
        Index("ix_sessions_user_family", "user_id", "family_id"),
    )


class OtpChallenge(Base):
    __tablename__ = "otp_challenges"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    purpose = Column(String(32), nullable=False, default="register")  # register, login
    contact = Column(String(255), nullable=False, index=True)
    code_hash = Column(String(128), nullable=False)
    language = Column(String(10), nullable=False, default="en")
    consent = Column(JSON, nullable=True)
    password_hash = Column(String(255), nullable=True)
    attempts = Column(Integer, nullable=False, default=0)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    consumed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)


class FamilyInvitation(Base):
    __tablename__ = "family_invitations"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    token_hash = Column(String(128), unique=True, nullable=False)
    owner_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    contact = Column(String(255), nullable=False)
    role = Column(String(32), nullable=False)  # caregiver or family_member only
    permissions = Column(JSON, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    accepted_at = Column(DateTime(timezone=True), nullable=True)
    accepted_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

class UserSetting(Base):
    __tablename__ = "user_settings"

    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    language = Column(String(10), nullable=False, default="en")  # en, ta
    theme = Column(String(32), nullable=False, default="dark")   # dark, light, system
    font_scale = Column(Float, nullable=False, default=1.0)
    high_contrast = Column(Boolean, nullable=False, default=False)
    simple_mode = Column(Boolean, nullable=False, default=False)
    quiet_hours = Column(JSON, nullable=True)
    units = Column(JSON, nullable=False, default=lambda: {"temp": "celsius", "glucose": "mg_dl"})

    user = relationship("User", back_populates="settings")

class AppInstallation(Base):
    __tablename__ = "app_installations"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    platform = Column(String(32), nullable=False)  # android, ios, web
    push_token = Column(String(255), unique=True, nullable=False)
    app_version = Column(String(32), nullable=True)
    last_seen_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

# -------------------------------------------------------------
# 2. Health Monitoring & Timeseries
# -------------------------------------------------------------
class MetricType(Base):
    __tablename__ = "metric_types"

    code = Column(String(32), primary_key=True)  # bp, heart_rate, spo2, body_temp, glucose, steps, sleep, respiratory_rate
    display_name = Column(JSON, nullable=False)  # {"en": "Heart Rate", "ta": "இதய துடிப்பு"}
    canonical_unit = Column(String(32), nullable=False)
    value_schema = Column(JSON, nullable=False)
    plausibility = Column(JSON, nullable=False)  # {"min": 30, "max": 240}

class HealthReading(Base):
    __tablename__ = "health_readings"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    metric_code = Column(String(32), ForeignKey("metric_types.code"), nullable=False)
    measured_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    tz_offset_min = Column(Integer, nullable=False, default=330) # default IST (+05:30)
    value_num = Column(Float, nullable=True)
    value_json = Column(JSON, nullable=True)  # e.g. {"systolic": 120, "diastolic": 80}
    unit = Column(String(32), nullable=False)
    source_type = Column(String(32), nullable=False, default="manual")  # manual, device, import, estimated
    device_id = Column(String(36), ForeignKey("devices.id", ondelete="SET NULL"), nullable=True)
    source_record_id = Column(String(128), nullable=True)
    origin_app = Column(String(128), nullable=True)
    quality = Column(String(32), nullable=True)
    entered_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

    user = relationship("User", foreign_keys=[user_id], back_populates="readings")
    device = relationship("Device")
    metric = relationship("MetricType")
    alerts = relationship("Alert", back_populates="reading", cascade="all, delete-orphan")

    __table_args__ = (
        Index("ix_readings_user_metric_time", "user_id", "metric_code", "measured_at"),
        UniqueConstraint("user_id", "metric_code", "source_type", "source_record_id", name="uq_user_source_record"),
    )

class ReadingAggregate(Base):
    __tablename__ = "reading_aggregates"

    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    metric_code = Column(String(32), ForeignKey("metric_types.code"), primary_key=True)
    day = Column(Date, primary_key=True)
    n = Column(Integer, nullable=False, default=1)
    min_v = Column(Float, nullable=True)
    max_v = Column(Float, nullable=True)
    avg_v = Column(Float, nullable=True)
    last_at = Column(DateTime(timezone=True), nullable=True)

class ReferenceRule(Base):
    __tablename__ = "reference_rules"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    metric_code = Column(String(32), ForeignKey("metric_types.code"), nullable=False)
    version = Column(Integer, nullable=False, default=1)
    definition = Column(JSON, nullable=False) # e.g. {"normal_min": 60, "normal_max": 100, "critical_high": 140}
    approved_by = Column(String(255), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    active = Column(Boolean, nullable=False, default=True)

class Alert(Base):
    __tablename__ = "alerts"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    reading_id = Column(String(36), ForeignKey("health_readings.id", ondelete="CASCADE"), nullable=True)
    rule_id = Column(String(36), ForeignKey("reference_rules.id", ondelete="SET NULL"), nullable=True)
    severity = Column(String(32), nullable=False, default="attention") # attention, at_risk, critical
    message = Column(JSON, nullable=False) # {"en": "...", "ta": "..."}
    status = Column(String(32), nullable=False, default="open") # open, acknowledged, snoozed, closed
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)

    reading = relationship("HealthReading", back_populates="alerts")
    __table_args__ = (
        Index("ix_alerts_user_status", "user_id", "status"),
    )

# -------------------------------------------------------------
# 3. Wearable Integration & Devices
# -------------------------------------------------------------
class DeviceRegistry(Base):
    __tablename__ = "device_registry"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    brand = Column(String(64), nullable=False)
    model = Column(String(128), nullable=False)
    platform = Column(String(32), nullable=False) # android, ios
    route = Column(String(64), nullable=False) # health_connect, healthkit, ble, manufacturer_api
    support_level = Column(String(32), nullable=False) # supported, partial, unsupported, unverified
    metrics = Column(JSON, nullable=False) # ["heart_rate", "spo2", "steps"]
    evidence = Column(String(255), nullable=True)

    __table_args__ = (UniqueConstraint("brand", "model", "platform", "route", name="uq_device_reg"),)

class Device(Base):
    __tablename__ = "devices"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    registry_id = Column(String(36), ForeignKey("device_registry.id", ondelete="SET NULL"), nullable=True)
    display_name = Column(String(128), nullable=False)
    route = Column(String(64), nullable=False)
    priority = Column(Integer, nullable=False, default=100) # lower wins on conflict
    status = Column(String(32), nullable=False, default="connected") # connected, syncing, disconnected, error
    last_sync_at = Column(DateTime(timezone=True), nullable=True)
    external_ref = Column(String(255), nullable=True)
    removed_at = Column(DateTime(timezone=True), nullable=True)

    user = relationship("User", back_populates="devices")
    connections = relationship("DeviceConnection", back_populates="device", cascade="all, delete-orphan")
    sync_runs = relationship("SyncRun", back_populates="device", cascade="all, delete-orphan")
    __table_args__ = (
        Index("ix_devices_user_removed", "user_id", "removed_at"),
    )

class DeviceConnection(Base):
    __tablename__ = "device_connections"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    device_id = Column(String(36), ForeignKey("devices.id", ondelete="CASCADE"), nullable=False)
    metric_code = Column(String(32), ForeignKey("metric_types.code"), nullable=False)
    granted = Column(Boolean, nullable=False, default=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    token_ref = Column(String(255), nullable=True)

    device = relationship("Device", back_populates="connections")
    __table_args__ = (UniqueConstraint("device_id", "metric_code", name="uq_dev_conn_metric"),)

class SyncRun(Base):
    __tablename__ = "sync_runs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    device_id = Column(String(36), ForeignKey("devices.id", ondelete="CASCADE"), nullable=False)
    trigger = Column(String(32), nullable=False, default="auto") # auto, manual, background, import
    started_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    finished_at = Column(DateTime(timezone=True), nullable=True)
    accepted = Column(Integer, nullable=False, default=0)
    duplicates = Column(Integer, nullable=False, default=0)
    rejected = Column(Integer, nullable=False, default=0)
    error_code = Column(String(64), nullable=True)
    idempotency_key = Column(String(128), unique=True, nullable=False)

    device = relationship("Device", back_populates="sync_runs")

# -------------------------------------------------------------
# 4. Medication Management
# -------------------------------------------------------------
class Medication(Base):
    __tablename__ = "medications"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(128), nullable=False)
    strength_text = Column(String(64), nullable=True)
    form = Column(String(64), nullable=True) # tablet, capsule, syrup, injection
    quantity_on_hand = Column(Integer, nullable=True)
    start_date = Column(Date, nullable=False, default=date.today)
    end_date = Column(Date, nullable=True)
    active = Column(Boolean, nullable=False, default=True)

    user = relationship("User", back_populates="medications")
    schedules = relationship("MedicationSchedule", back_populates="medication", cascade="all, delete-orphan")

class MedicationSchedule(Base):
    __tablename__ = "medication_schedules"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    medication_id = Column(String(36), ForeignKey("medications.id", ondelete="CASCADE"), nullable=False)
    dose_text = Column(String(64), nullable=False) # e.g. "1 tablet"
    times_local = Column(JSON, nullable=False) # ["08:00", "20:00"]
    days_of_week = Column(JSON, nullable=True) # [0,1,2,3,4,5,6]
    tz = Column(String(64), nullable=False, default="Asia/Kolkata")
    grace_minutes = Column(Integer, nullable=False, default=60)

    medication = relationship("Medication", back_populates="schedules")
    dose_events = relationship("DoseEvent", back_populates="schedule", cascade="all, delete-orphan")

class DoseEvent(Base):
    __tablename__ = "dose_events"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    schedule_id = Column(String(36), ForeignKey("medication_schedules.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    due_at = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(32), nullable=False, default="pending") # pending, taken, skipped, missed
    acted_at = Column(DateTime(timezone=True), nullable=True)
    reason = Column(String(255), nullable=True)

    schedule = relationship("MedicationSchedule", back_populates="dose_events")
    __table_args__ = (
        Index("ix_dose_events_user_due", "user_id", "due_at"),
    )

# -------------------------------------------------------------
# 5. Food & Nutrition
# -------------------------------------------------------------
class FoodCatalog(Base):
    __tablename__ = "food_catalog"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    name = Column(JSON, nullable=False) # {"en": "Idli", "ta": "இட்லி"}
    source = Column(String(64), nullable=False, default="IFCT 2017")
    source_ref = Column(String(128), nullable=True)
    per_100g = Column(JSON, nullable=False) # {"kcal": 140, "protein_g": 4.1, "fiber_g": 1.5, "carbs_g": 28.0, "fat_g": 0.4}

class Meal(Base):
    __tablename__ = "meals"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    eaten_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    meal_type = Column(String(32), nullable=True) # breakfast, lunch, dinner, snack
    image_key = Column(String(255), nullable=True)
    status = Column(String(32), nullable=False, default="analysed") # analysed, confirmed
    total_estimate = Column(JSON, nullable=False)

    user = relationship("User", back_populates="meals")
    items = relationship("MealItem", back_populates="meal", cascade="all, delete-orphan")

class MealItem(Base):
    __tablename__ = "meal_items"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    meal_id = Column(String(36), ForeignKey("meals.id", ondelete="CASCADE"), nullable=False)
    catalog_id = Column(String(36), ForeignKey("food_catalog.id", ondelete="SET NULL"), nullable=True)
    label = Column(String(128), nullable=False)
    grams = Column(Float, nullable=False)
    portion_confidence = Column(Float, nullable=True)
    recognition_confidence = Column(Float, nullable=True)
    user_corrected = Column(Boolean, nullable=False, default=False)
    nutrients = Column(JSON, nullable=False)

    meal = relationship("Meal", back_populates="items")

class UserGoal(Base):
    __tablename__ = "user_goals"

    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    goals = Column(JSON, nullable=False) # {"steps": 8000, "calories": 2000, "protein_g": 60, "water_ml": 2500}

# -------------------------------------------------------------
# 6. AI Assistant
# -------------------------------------------------------------
class AiConversation(Base):
    __tablename__ = "ai_conversations"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    subject_user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    language = Column(String(10), nullable=False, default="en")
    started_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    deleted_at = Column(DateTime(timezone=True), nullable=True)

    messages = relationship("AiMessage", back_populates="conversation", cascade="all, delete-orphan")
    __table_args__ = (
        Index("ix_ai_conv_user_subject", "user_id", "subject_user_id"),
    )

class AiMessage(Base):
    __tablename__ = "ai_messages"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    conversation_id = Column(String(36), ForeignKey("ai_conversations.id", ondelete="CASCADE"), nullable=False)
    role = Column(String(16), nullable=False) # user, assistant, system
    content = Column(Text, nullable=False)
    data_refs = Column(JSON, nullable=True)
    safety_outcome = Column(String(32), nullable=True) # passed, blocked, fallback
    model = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

    conversation = relationship("AiConversation", back_populates="messages")

class ContentDocument(Base):
    __tablename__ = "content_documents"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    title = Column(JSON, nullable=False)
    body = Column(Text, nullable=False)
    lang = Column(String(10), nullable=False, default="en")
    approved_by = Column(String(128), nullable=True)
    active = Column(Boolean, nullable=False, default=True)

# -------------------------------------------------------------
# 7. Emergency Management
# -------------------------------------------------------------
class EmergencyContact(Base):
    __tablename__ = "emergency_contacts"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(128), nullable=False)
    phone_e164 = Column(String(32), nullable=False)
    contact_relationship = Column("relationship", String(64), nullable=True)
    priority = Column(Integer, nullable=False, default=1)
    linked_user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    user = relationship("User", foreign_keys=[user_id], back_populates="emergency_contacts")

class SosEvent(Base):
    __tablename__ = "sos_events"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    triggered_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    status = Column(String(32), nullable=False, default="sent") # countdown, cancelled, sent, partially_failed, acknowledged
    lat = Column(Float, nullable=True)
    lng = Column(Float, nullable=True)
    location_age_s = Column(Integer, nullable=True)
    accuracy_m = Column(Integer, nullable=True)
    cancelled_at = Column(DateTime(timezone=True), nullable=True)

    user = relationship("User", back_populates="sos_events")
    deliveries = relationship("SosDelivery", back_populates="sos_event", cascade="all, delete-orphan")

class SosDelivery(Base):
    __tablename__ = "sos_deliveries"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    sos_id = Column(String(36), ForeignKey("sos_events.id", ondelete="CASCADE"), nullable=False)
    contact_id = Column(String(36), ForeignKey("emergency_contacts.id", ondelete="CASCADE"), nullable=False)
    channel = Column(String(32), nullable=False) # push, sms, voice
    status = Column(String(32), nullable=False, default="queued") # queued, sent, delivered, failed
    attempts = Column(Integer, nullable=False, default=0)
    provider_ref = Column(String(128), nullable=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)

    sos_event = relationship("SosEvent", back_populates="deliveries")

# -------------------------------------------------------------
# 8. Family & Caregiver Sharing
# -------------------------------------------------------------
class FamilyLink(Base):
    __tablename__ = "family_links"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    owner_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    member_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    member_role = Column(String(32), nullable=False, default="family_member") # family_member, caregiver
    status = Column(String(32), nullable=False, default="invited") # invited, active, revoked
    invite_token_hash = Column(String(255), unique=True, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

    permissions = relationship("LinkPermission", back_populates="family_link", cascade="all, delete-orphan")
    __table_args__ = (
        UniqueConstraint("owner_id", "member_id", name="uq_owner_member_link"),
        Index("ix_family_links_member_status", "member_id", "status"),
    )

class LinkPermission(Base):
    __tablename__ = "link_permissions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    link_id = Column(String(36), ForeignKey("family_links.id", ondelete="CASCADE"), nullable=False)
    category = Column(String(32), nullable=False) # vitals, medication, nutrition, reports, sos_alerts, ai_summary
    allowed = Column(Boolean, nullable=False, default=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

    family_link = relationship("FamilyLink", back_populates="permissions")
    __table_args__ = (UniqueConstraint("link_id", "category", name="uq_link_category"),)

# -------------------------------------------------------------
# 9. Reports, Notifications & Audit
# -------------------------------------------------------------
class Notification(Base):
    __tablename__ = "notifications"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    type = Column(String(32), nullable=False) # alert, medication, reminder, device, sos, system
    payload = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    read_at = Column(DateTime(timezone=True), nullable=True)

    user = relationship("User", back_populates="notifications")
    __table_args__ = (
        Index("ix_notifications_user_read", "user_id", "read_at"),
    )

class Report(Base):
    __tablename__ = "reports"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(32), nullable=False) # daily, weekly, monthly
    period_start = Column(Date, nullable=False)
    period_end = Column(Date, nullable=False)
    language = Column(String(10), nullable=False, default="en")
    file_key = Column(String(255), nullable=True)
    completeness = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)

    user = relationship("User", back_populates="reports")
    shares = relationship("ReportShare", back_populates="report", cascade="all, delete-orphan")

class ReportShare(Base):
    __tablename__ = "report_shares"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    report_id = Column(String(36), ForeignKey("reports.id", ondelete="CASCADE"), nullable=False)
    token_hash = Column(String(255), unique=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    access_count = Column(Integer, nullable=False, default=0)

    report = relationship("Report", back_populates="shares")

class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    actor_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    subject_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action = Column(String(64), nullable=False) # login, permission_change, data_access, share, sos, admin_access
    detail = Column(JSON, nullable=True)
    at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    ip = Column(String(64), nullable=True)
    __table_args__ = (
        Index("ix_audit_logs_subject_at", "subject_id", "at"),
    )

