import asyncio
import sys
import uuid
from datetime import datetime, timezone, timedelta, date

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from sqlalchemy import select, func
from src.core.database import engine, Base, AsyncSessionLocal
from src.core.models import (
    User, UserProfile, UserRole, UserSetting, Consent, MetricType, ReferenceRule,
    DeviceRegistry, Device, DeviceConnection, FoodCatalog, Medication,
    MedicationSchedule, DoseEvent, EmergencyContact, HealthReading, FamilyLink, LinkPermission,
    Alert, Notification
)
from src.core.security import hash_password

async def seed_reference_data(db) -> None:
    """Seed idempotent clinical reference rules, metric types, device catalog, and IFCT food catalog."""
    print("Seeding metric types...")
    metric_defs = [
        MetricType(
            code="bp",
            display_name={"en": "Blood Pressure", "ta": "இரத்த அழுத்தம்"},
            canonical_unit="mmHg",
            value_schema={"type": "object", "properties": {"systolic": "number", "diastolic": "number"}},
            plausibility={"min": 40, "max": 260}
        ),
        MetricType(
            code="heart_rate",
            display_name={"en": "Heart Rate", "ta": "இதய துடிப்பு"},
            canonical_unit="bpm",
            value_schema={"type": "number"},
            plausibility={"min": 30, "max": 240}
        ),
        MetricType(
            code="spo2",
            display_name={"en": "Oxygen Saturation (SpO2)", "ta": "ஆக்சிஜன் அளவு (SpO2)"},
            canonical_unit="percent",
            value_schema={"type": "number"},
            plausibility={"min": 50, "max": 100}
        ),
        MetricType(
            code="body_temp",
            display_name={"en": "Body Temperature", "ta": "உடல் வெப்பநிலை"},
            canonical_unit="celsius",
            value_schema={"type": "number"},
            plausibility={"min": 34.0, "max": 43.0}
        ),
        MetricType(
            code="glucose",
            display_name={"en": "Blood Glucose", "ta": "இரத்த சர்க்கரை"},
            canonical_unit="mg_dl",
            value_schema={"type": "number"},
            plausibility={"min": 30, "max": 600}
        ),
        MetricType(
            code="steps",
            display_name={"en": "Steps & Activity", "ta": "நடைகள் & செயல்பாடு"},
            canonical_unit="count",
            value_schema={"type": "number"},
            plausibility={"min": 0, "max": 100000}
        ),
        MetricType(
            code="sleep",
            display_name={"en": "Sleep Duration", "ta": "தூக்க நேரம்"},
            canonical_unit="minutes",
            value_schema={"type": "number"},
            plausibility={"min": 0, "max": 1440}
        ),
        MetricType(
            code="respiratory_rate",
            display_name={"en": "Respiratory Rate", "ta": "சுவாச வீதம்"},
            canonical_unit="breaths_min",
            value_schema={"type": "number"},
            plausibility={"min": 6, "max": 60}
        )
    ]
    for m in metric_defs:
        await db.merge(m)

    print("Seeding clinician-approved reference rules...")
    rules_cnt = (await db.execute(select(func.count(ReferenceRule.id)))).scalar() or 0
    if rules_cnt == 0:
        rules = [
            ReferenceRule(
                metric_code="bp",
                version=1,
                definition={
                    "normal_systolic_max": 120, "normal_diastolic_max": 80,
                    "at_risk_systolic": 140, "at_risk_diastolic": 90,
                    "critical_systolic": 180, "critical_diastolic": 120,
                    "low_systolic": 90, "low_diastolic": 60
                },
                approved_by="Dr. Ramesh (General Physician)",
                approved_at=datetime.now(timezone.utc),
                active=True
            ),
            ReferenceRule(
                metric_code="heart_rate",
                version=1,
                definition={"normal_min": 60, "normal_max": 100, "critical_low": 40, "critical_high": 140},
                approved_by="Dr. Ramesh (General Physician)",
                approved_at=datetime.now(timezone.utc),
                active=True
            ),
            ReferenceRule(
                metric_code="spo2",
                version=1,
                definition={"normal_min": 95, "critical_low": 90},
                approved_by="Dr. Ramesh (General Physician)",
                approved_at=datetime.now(timezone.utc),
                active=True
            ),
            ReferenceRule(
                metric_code="body_temp",
                version=1,
                definition={"normal_min": 36.1, "normal_max": 37.5, "critical_high": 39.5, "critical_low": 35.0},
                approved_by="Dr. Ramesh (General Physician)",
                approved_at=datetime.now(timezone.utc),
                active=True
            ),
            ReferenceRule(
                metric_code="glucose",
                version=1,
                definition={"normal_min": 70, "normal_max": 140, "critical_low": 50, "critical_high": 300},
                approved_by="Dr. Ramesh (General Physician)",
                approved_at=datetime.now(timezone.utc),
                active=True
            ),
            ReferenceRule(
                metric_code="respiratory_rate",
                version=1,
                definition={"normal_min": 12, "normal_max": 20, "critical_low": 8, "critical_high": 28},
                approved_by="Dr. Ramesh (General Physician)",
                approved_at=datetime.now(timezone.utc),
                active=True
            )
        ]
        for r in rules:
            db.add(r)

    print("Seeding device registry models...")
    devices_to_seed = [
        DeviceRegistry(
            brand="Apple",
            model="Apple Watch Series 8/9/Ultra",
            platform="ios",
            route="healthkit",
            support_level="supported",
            metrics=["heart_rate", "spo2", "steps", "sleep", "respiratory_rate"],
            evidence="Verified with HealthKit iOS 17 framework testing",
        ),
        DeviceRegistry(
            brand="Samsung",
            model="Galaxy Watch 5/6",
            platform="android",
            route="health_connect",
            support_level="supported",
            metrics=["heart_rate", "spo2", "steps", "sleep", "body_temp"],
            evidence="Verified with Samsung Health to Android Health Connect Jetpack client",
        ),
        DeviceRegistry(
            brand="ICE",
            model="ICE Smart / ICE Fit",
            platform="android",
            route="health_connect",
            support_level="partial",
            metrics=["heart_rate", "spo2", "steps", "sleep"],
            evidence="ICE Smart companion app Android Health Connect sharing supported",
        ),
        DeviceRegistry(
            brand="Noise",
            model="ColorFit Pro 4/5",
            platform="android",
            route="health_connect",
            support_level="partial",
            metrics=["heart_rate", "spo2", "steps", "sleep"],
            evidence="NoiseFit companion app to Health Connect verified",
        ),
        DeviceRegistry(
            brand="boAt",
            model="Wave Call / Storm",
            platform="android",
            route="health_connect",
            support_level="partial",
            metrics=["heart_rate", "steps", "sleep"],
            evidence="boAt Crest app to Health Connect partial bridge verified",
        ),
        DeviceRegistry(
            brand="Fire-Boltt",
            model="Gladiator / Ninja",
            platform="android",
            route="health_connect",
            support_level="partial",
            metrics=["heart_rate", "steps", "sleep"],
            evidence="Da Fit companion app bridge verified",
        ),
        DeviceRegistry(
            brand="Amazfit",
            model="GTR / GTS / Bip / Balance",
            platform="android",
            route="health_connect",
            support_level="supported",
            metrics=["heart_rate", "spo2", "steps", "sleep"],
            evidence="Zepp companion app Android Health Connect integration verified",
        ),
        DeviceRegistry(
            brand="Xiaomi",
            model="Smart Band 7/8/9 / Watch S1/S3",
            platform="android",
            route="health_connect",
            support_level="supported",
            metrics=["heart_rate", "spo2", "steps", "sleep"],
            evidence="Mi Fitness Android Health Connect integration verified",
        ),
        DeviceRegistry(
            brand="Fitbit",
            model="Charge 5/6 / Versa / Sense",
            platform="android",
            route="health_connect",
            support_level="supported",
            metrics=["heart_rate", "spo2", "steps", "sleep", "respiratory_rate", "body_temp"],
            evidence="Fitbit mobile Health Connect export verified",
        ),
        DeviceRegistry(
            brand="Fitbit",
            model="Fitbit Cloud OAuth2 (Web API)",
            platform="cloud",
            route="manufacturer_api",
            support_level="partial",
            metrics=["heart_rate", "spo2", "steps", "sleep", "respiratory_rate"],
            evidence="Official Fitbit Web API OAuth2 adapter contract (requires OAuth consent)",
        ),
        DeviceRegistry(
            brand="Garmin",
            model="Venu / Forerunner / Fenix / Vivoactive",
            platform="android",
            route="health_connect",
            support_level="supported",
            metrics=["heart_rate", "steps", "sleep"],
            evidence="Garmin Connect v5.14.1+ one-way Health Connect write supported",
        ),
        DeviceRegistry(
            brand="Garmin",
            model="Garmin Health API (Partner Cloud)",
            platform="cloud",
            route="manufacturer_api",
            support_level="partial",
            metrics=["heart_rate", "spo2", "steps", "sleep", "respiratory_rate"],
            evidence="Enterprise Garmin Health API partner adapter contract",
        ),
        DeviceRegistry(
            brand="Google",
            model="Pixel Watch 2",
            platform="android",
            route="health_connect",
            support_level="supported",
            metrics=["heart_rate", "spo2", "steps", "sleep", "body_temp", "respiratory_rate"],
            evidence="Native Health Connect integration verified",
        ),
        DeviceRegistry(
            brand="OMRON",
            model="Complete Blood Pressure Monitor",
            platform="android",
            route="ble",
            support_level="supported",
            metrics=["bp", "heart_rate"],
            evidence="Standard Bluetooth SIG Blood Pressure Profile 0x1810 verified",
        ),
        DeviceRegistry(
            brand="Standard BLE",
            model="Generic BLE Health Monitor (GATT SIG)",
            platform="universal",
            route="ble",
            support_level="supported",
            metrics=["heart_rate", "spo2", "bp", "body_temp", "glucose"],
            evidence="Bluetooth SIG standard GATT services (0x180D, 0x1822, 0x1810, 0x1809, 0x1808)",
        ),
    ]
    for d in devices_to_seed:
        existing_reg = (
            await db.execute(
                select(DeviceRegistry).where(
                    DeviceRegistry.brand == d.brand,
                    DeviceRegistry.model == d.model,
                    DeviceRegistry.platform == d.platform,
                    DeviceRegistry.route == d.route,
                )
            )
        ).scalar_one_or_none()
        if not existing_reg:
            db.add(d)

    print("Seeding Indian Food Composition Table entries...")
    food_cnt = (await db.execute(select(func.count(FoodCatalog.id)))).scalar() or 0
    if food_cnt == 0:
        foods = [
            FoodCatalog(
                name={"en": "Steamed Idli (2 pcs)", "ta": "இட்லி (2 எண்ணிக்கை)"},
                source="IFCT 2017",
                source_ref="C001",
                per_100g={"kcal": 136.0, "protein_g": 4.2, "fiber_g": 1.4, "carbs_g": 28.5, "fat_g": 0.4}
            ),
            FoodCatalog(
                name={"en": "Plain Dosa", "ta": "தோசை"},
                source="IFCT 2017",
                source_ref="C002",
                per_100g={"kcal": 168.0, "protein_g": 3.9, "fiber_g": 1.8, "carbs_g": 29.0, "fat_g": 3.7}
            ),
            FoodCatalog(
                name={"en": "Vegetable Sambar", "ta": "காய்கறி சாம்பார்"},
                source="IFCT 2017",
                source_ref="C003",
                per_100g={"kcal": 73.0, "protein_g": 3.2, "fiber_g": 2.1, "carbs_g": 10.0, "fat_g": 2.3}
            ),
            FoodCatalog(
                name={"en": "Ven Pongal", "ta": "வெண் பொங்கல்"},
                source="IFCT 2017",
                source_ref="C004",
                per_100g={"kcal": 185.0, "protein_g": 4.8, "fiber_g": 1.6, "carbs_g": 26.0, "fat_g": 7.0}
            ),
            FoodCatalog(
                name={"en": "Whole Wheat Roti / Chapati", "ta": "சப்பாத்தி"},
                source="IFCT 2017",
                source_ref="C005",
                per_100g={"kcal": 264.0, "protein_g": 9.1, "fiber_g": 3.9, "carbs_g": 55.0, "fat_g": 3.2}
            ),
            FoodCatalog(
                name={"en": "Brown Rice with Dal", "ta": "பருப்பு சாதம்"},
                source="IFCT 2017",
                source_ref="C006",
                per_100g={"kcal": 125.0, "protein_g": 4.5, "fiber_g": 2.2, "carbs_g": 23.0, "fat_g": 1.5}
            ),
            FoodCatalog(
                name={"en": "Fresh Mixed Salad", "ta": "காய்கறி சாலட்"},
                source="IFCT 2017",
                source_ref="C007",
                per_100g={"kcal": 35.0, "protein_g": 1.2, "fiber_g": 2.5, "carbs_g": 6.0, "fat_g": 0.2}
            )
        ]
        for f in foods:
            db.add(f)


async def seed():
    print("Initializing database tables...")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        await seed_reference_data(db)
        await db.flush()

        print("Seeding personas (Admin, Caretaker 1, Caretaker 2, Candidate 1)...")
        # 0. System Administrator
        user_admin = User(
            id="usr-admin-000",
            phone_e164="+919999900000",
            email="admin@shms.health",
            password_hash=hash_password("Admin@SHMS2026!"),
            status="active"
        )
        await db.merge(user_admin)
        await db.merge(UserProfile(user_id="usr-admin-000", full_name="System Admin"))
        await db.merge(UserRole(id="role-admin", user_id="usr-admin-000", role="admin"))

        # 1. Caretaker 1
        user_ct1 = User(
            id="usr-caretaker-001",
            phone_e164="+919876543211",
            email="caretaker1@shms.health",
            password_hash=hash_password("Caretaker1#2026"),
            status="active"
        )
        await db.merge(user_ct1)
        await db.merge(UserProfile(user_id="usr-caretaker-001", full_name="Caretaker 1"))
        await db.merge(UserRole(id="role-caretaker-1", user_id="usr-caretaker-001", role="caregiver"))

        # 2. Caretaker 2
        user_ct2 = User(
            id="usr-caretaker-002",
            phone_e164="+919876543212",
            email="caretaker2@shms.health",
            password_hash=hash_password("Caretaker2#2026"),
            status="active"
        )
        await db.merge(user_ct2)
        await db.merge(UserProfile(user_id="usr-caretaker-002", full_name="Caretaker 2"))
        await db.merge(UserRole(id="role-caretaker-2", user_id="usr-caretaker-002", role="caregiver"))

        # 3. Candidate 1 (Primary Candidate)
        user_cand1 = User(
            id="usr-candidate-001",
            phone_e164="+919876543210",
            email="candidate1@shms.health",
            password_hash=hash_password("Candidate1#2026"),
            status="active"
        )
        await db.merge(user_cand1)
        await db.merge(UserProfile(
            user_id="usr-candidate-001",
            full_name="Candidate 1",
            date_of_birth=date(1960, 5, 14),
            sex="female",
            height_cm=160.0,
            weight_kg=64.0,
            declared_context={"conditions": ["Hypertension"], "allergies": ["Peanuts"], "diet": "Vegetarian"},
            emergency_info={"blood_group": "B+", "notes": "Takes BP medication daily at 8 AM"}
        ))
        await db.merge(UserRole(id="role-candidate-1", user_id="usr-candidate-001", role="primary_user"))
        await db.merge(UserSetting(
            user_id="usr-candidate-001",
            language="en",
            theme="dark",
            font_scale=1.0,
            high_contrast=False,
            simple_mode=False
        ))
        await db.merge(Consent(id="c-candidate-1", user_id="usr-candidate-001", purpose="health_data", granted=True))
        await db.flush()

        # Links: Candidate 1 linked exclusively to Caretaker 1
        link_ct1 = FamilyLink(
            id="lnk-cand1-ct1",
            owner_id="usr-candidate-001",
            member_id="usr-caretaker-001",
            member_role="caregiver",
            status="active"
        )
        await db.merge(link_ct1)
        await db.flush()
        for cat in ["vitals", "medication", "sos_alerts", "ai_summary", "reports"]:
            await db.merge(LinkPermission(id=f"perm-ct1-{cat}", link_id="lnk-cand1-ct1", category=cat, allowed=True))

        # 4. Candidate 2 (Linked exclusively to Caretaker 2)
        user_cand2 = User(
            id="usr-candidate-002",
            phone_e164="+919876543220",
            email="candidate2@shms.health",
            password_hash=hash_password("Candidate2#2026"),
            status="active"
        )
        await db.merge(user_cand2)
        await db.merge(UserProfile(
            user_id="usr-candidate-002",
            full_name="Candidate 2",
            date_of_birth=date(1964, 8, 22),
            sex="male",
            height_cm=172.0,
            weight_kg=71.0,
            declared_context={"conditions": ["Type 2 Diabetes"], "allergies": [], "diet": "Vegetarian"},
            emergency_info={"blood_group": "O+", "notes": "Monitor post-prandial glucose"}
        ))
        await db.merge(UserRole(id="role-candidate-2", user_id="usr-candidate-002", role="primary_user"))
        await db.merge(UserSetting(
            user_id="usr-candidate-002",
            language="en",
            theme="dark",
            font_scale=1.0,
            high_contrast=False,
            simple_mode=False
        ))
        await db.merge(Consent(id="c-candidate-2", user_id="usr-candidate-002", purpose="health_data", granted=True))
        await db.flush()

        link_ct2 = FamilyLink(
            id="lnk-cand2-ct2",
            owner_id="usr-candidate-002",
            member_id="usr-caretaker-002",
            member_role="caregiver",
            status="active"
        )
        await db.merge(link_ct2)
        await db.flush()
        for cat in ["vitals", "medication", "sos_alerts", "ai_summary", "reports"]:
            await db.merge(LinkPermission(id=f"perm-ct2-{cat}", link_id="lnk-cand2-ct2", category=cat, allowed=True))

        # Emergency Contacts for Candidate 1 & Candidate 2
        await db.merge(EmergencyContact(
            id="ec-1",
            user_id="usr-candidate-001",
            name="Caretaker 1",
            phone_e164="+919876543211",
            contact_relationship="Caretaker",
            priority=1,
            linked_user_id="usr-caretaker-001"
        ))
        await db.merge(EmergencyContact(
            id="ec-2",
            user_id="usr-candidate-002",
            name="Caretaker 2",
            phone_e164="+919876543212",
            contact_relationship="Caretaker",
            priority=1,
            linked_user_id="usr-caretaker-002"
        ))

        # Seed initial health readings for Candidate 1
        now = datetime.now(timezone.utc)
        sample_readings = [
            HealthReading(
                id="hr-bp-01",
                user_id="usr-candidate-001",
                metric_code="bp",
                measured_at=now - timedelta(hours=2),
                value_json={"systolic": 124, "diastolic": 80},
                unit="mmHg",
                source_type="manual",
                quality="verified"
            ),
            HealthReading(
                id="hr-hr-01",
                user_id="usr-candidate-001",
                metric_code="heart_rate",
                measured_at=now - timedelta(minutes=15),
                value_num=74.0,
                unit="bpm",
                source_type="device",
                quality="good",
                origin_app="com.samsung.health"
            ),
            HealthReading(
                id="hr-spo2-01",
                user_id="usr-candidate-001",
                metric_code="spo2",
                measured_at=now - timedelta(minutes=15),
                value_num=98.0,
                unit="percent",
                source_type="device",
                quality="good"
            ),
            HealthReading(
                id="hr-temp-01",
                user_id="usr-candidate-001",
                metric_code="body_temp",
                measured_at=now - timedelta(hours=4),
                value_num=36.7,
                unit="celsius",
                source_type="manual",
                quality="verified"
            ),
            HealthReading(
                id="hr-glucose-01",
                user_id="usr-candidate-001",
                metric_code="glucose",
                measured_at=now - timedelta(hours=5),
                value_num=112.0,
                unit="mg_dl",
                source_type="manual",
                quality="verified"
            ),
            HealthReading(
                id="hr-steps-01",
                user_id="usr-candidate-001",
                metric_code="steps",
                measured_at=now - timedelta(hours=1),
                value_num=4620.0,
                unit="count",
                source_type="device"
            ),
            HealthReading(
                id="hr-resp-01",
                user_id="usr-candidate-001",
                metric_code="respiratory_rate",
                measured_at=now - timedelta(minutes=20),
                value_num=16.0,
                unit="breaths_min",
                source_type="device"
            )
        ]
        for r in sample_readings:
            await db.merge(r)

        # Medication for Candidate 1: Amlodipine 5mg
        med_bp = Medication(
            id="med-amlodipine-01",
            user_id="usr-candidate-001",
            name="Amlodipine Besylate",
            strength_text="5 mg",
            form="tablet",
            quantity_on_hand=24,
            start_date=date.today() - timedelta(days=60),
            active=True
        )
        await db.merge(med_bp)
        await db.flush()
        sched_bp = MedicationSchedule(
            id="sched-amlodipine-01",
            medication_id="med-amlodipine-01",
            dose_text="1 tablet with water",
            times_local=["08:00"],
            days_of_week=[0, 1, 2, 3, 4, 5, 6],
            tz="Asia/Kolkata",
            grace_minutes=60
        )
        await db.merge(sched_bp)
        await db.flush()

        # Today's dose event
        await db.merge(DoseEvent(
            id="dose-amlo-today",
            schedule_id="sched-amlodipine-01",
            user_id="usr-candidate-001",
            due_at=datetime(now.year, now.month, now.day, 8, 0, tzinfo=timezone.utc),
            status="taken",
            acted_at=datetime(now.year, now.month, now.day, 8, 5, tzinfo=timezone.utc)
        ))

        # Registered Smartwatch for Candidate 1
        await db.merge(Device(
            id="dev-samsung-cand1",
            user_id="usr-candidate-001",
            display_name="Candidate 1 Galaxy Watch 6",
            route="health_connect",
            priority=10,
            status="connected",
            external_ref='{"b":"Samsung","m":"Galaxy Watch 5/6","app":"Samsung Health","pf":"android"}',
            last_sync_at=now - timedelta(minutes=15)
        ))
        await db.flush()
        for m_code in ["heart_rate", "spo2", "steps", "sleep", "body_temp"]:
            await db.merge(DeviceConnection(
                id=f"conn-cand1-{m_code}",
                device_id="dev-samsung-cand1",
                metric_code=m_code,
                granted=True
            ))

        # Baseline vitals & alerts for Candidate 2 and initial caretaker alerts (one per candidate/caretaker)
        cand2_readings = [
            HealthReading(id="hr-c2-bp", user_id="usr-candidate-002", metric_code="bp", measured_at=now - timedelta(hours=1), value_json={"systolic": 122, "diastolic": 78}, unit="mmHg", source_type="manual", quality="verified"),
            HealthReading(id="hr-c2-hr", user_id="usr-candidate-002", metric_code="heart_rate", measured_at=now - timedelta(minutes=25), value_num=76.0, unit="bpm", source_type="device", quality="good"),
            HealthReading(id="hr-c2-spo2", user_id="usr-candidate-002", metric_code="spo2", measured_at=now - timedelta(minutes=25), value_num=97.0, unit="percent", source_type="device", quality="good"),
            HealthReading(id="hr-c2-glu", user_id="usr-candidate-002", metric_code="glucose", measured_at=now - timedelta(hours=2), value_num=148.0, unit="mg_dl", source_type="manual", quality="verified"),
        ]
        for r in cand2_readings:
            await db.merge(r)

        await db.merge(Alert(
            id="alert-cand1-init",
            user_id="usr-candidate-001",
            severity="at_risk",
            message={
                "en": "[Candidate 1] Evening blood pressure check advised by Admin.",
                "ta": "[Candidate 1] Evening blood pressure check advised by Admin.",
                "target_caretaker_ids": ["usr-caretaker-001"],
                "dispatched_by": "usr-admin-000",
                "suggestions": [],
            },
            status="open",
        ))
        await db.merge(Notification(
            id="notif-ct1-init",
            user_id="usr-caretaker-001",
            type="alert",
            payload={
                "alert_id": "alert-cand1-init",
                "candidate_id": "usr-candidate-001",
                "candidate_name": "Candidate 1",
                "severity": "at_risk",
                "message": "Evening blood pressure check advised by Admin.",
                "dispatched_by": "usr-admin-000",
            },
        ))

        await db.merge(Alert(
            id="alert-cand2-init",
            user_id="usr-candidate-002",
            severity="at_risk",
            message={
                "en": "[Candidate 2] Post-prandial glucose elevated (148 mg/dL). Caretaker 2 review needed.",
                "ta": "[Candidate 2] Post-prandial glucose elevated (148 mg/dL). Caretaker 2 review needed.",
                "target_caretaker_ids": ["usr-caretaker-002"],
                "dispatched_by": "usr-admin-000",
                "suggestions": [],
            },
            status="open",
        ))
        await db.merge(Notification(
            id="notif-ct2-init",
            user_id="usr-caretaker-002",
            type="alert",
            payload={
                "alert_id": "alert-cand2-init",
                "candidate_id": "usr-candidate-002",
                "candidate_name": "Candidate 2",
                "severity": "at_risk",
                "message": "Post-prandial glucose elevated (148 mg/dL). Caretaker 2 review needed.",
                "dispatched_by": "usr-admin-000",
            },
        ))

        await db.commit()
        print("Database seeding completed successfully!")

if __name__ == "__main__":
    asyncio.run(seed())
