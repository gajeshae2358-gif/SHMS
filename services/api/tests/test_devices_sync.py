import uuid
from datetime import datetime, timezone, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import desc, select

from src.core.database import AsyncSessionLocal
from src.core.models import Alert, HealthReading, SyncRun


@pytest.mark.asyncio
async def test_catalog_and_brand_compatibility_coverage(client: AsyncClient):
    res = await client.get("/api/v1/devices/catalog")
    assert res.status_code == 200
    data = res.json()["data"]

    adapters = {a["route"] for a in data["adapters"]}
    assert {"ble", "health_connect", "healthkit", "manufacturer_api"}.issubset(adapters)
    assert "180d" in data["ble_sig_profiles"]
    assert "1810" in data["ble_sig_profiles"]

    brands = {item["brand"] for item in data["items"]}
    expected_brands = {
        "ICE",
        "boAt",
        "Noise",
        "Fire-Boltt",
        "Samsung",
        "Amazfit",
        "Xiaomi",
        "Fitbit",
        "Garmin",
        "Google",
        "Apple",
        "OMRON",
        "Standard BLE",
    }
    assert expected_brands.issubset(brands)

    # Check specific brand compatibility responses (never crashes on multiple rows)
    for brand, model, platform in [
        ("ICE", "ICE Smart", "android"),
        ("Garmin", "Venu", "android"),
        ("Fitbit", "Charge 6", "android"),
        ("Samsung", "Galaxy Watch 6", "android"),
        ("OMRON", "Complete Blood Pressure Monitor", "android"),
    ]:
        chk = await client.get(
            f"/api/v1/devices/registry/check?brand={brand}&model={model}&platform={platform}"
        )
        assert chk.status_code == 200
        info = chk.json()["data"]
        assert info["brand"].lower() == brand.lower()
        assert isinstance(info["supported_metrics"], list) and len(info["supported_metrics"]) > 0
        assert isinstance(info["unsupported_metrics"], list)
        assert info["limitations"]

    # Unverified device must not claim false metric compatibility
    unk = await client.get(
        "/api/v1/devices/registry/check?brand=NoSuchBrandXYZ&model=MysteryWatch&platform=android"
    )
    assert unk.status_code == 200
    unk_data = unk.json()["data"]
    assert unk_data["support_level"] == "unverified"
    assert unk_data["supported_metrics"] == []
    assert unk_data["metrics"] == []


@pytest.mark.asyncio
async def test_connect_ble_disconnect_reconnect_permissions_and_remove(
    client: AsyncClient, candidate1_headers
):
    # Connect a Standard BLE Heart Rate strap advertising only 0x180D
    res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "Polar H10 BLE Test",
            "route": "ble",
            "brand": "Standard BLE",
            "model": "Generic BLE Health Monitor (GATT SIG)",
            "ble_device_id": "AA:BB:CC:DD:EE:01",
            "ble_services": ["0x180d"],
            "permissions": ["heart_rate", "bp"],
        },
        headers=candidate1_headers,
    )
    assert res.status_code == 201
    dev = res.json()["data"]
    dev_id = dev["id"]
    assert dev["status"] == "connected"
    assert dev["last_sync_at"] is None  # Pairing != synced data
    assert dev["supported_metrics"] == ["heart_rate"]
    assert "bp" in dev["unsupported_metrics"]

    # Permissions reflect honest capability filtering (heart_rate granted, bp not granted)
    perm_map = {p["metric_code"]: p["granted"] for p in dev["permissions"]}
    assert perm_map["heart_rate"] is True
    assert perm_map["bp"] is False

    # Reject unknown metric in permissions update
    bad_perm = await client.put(
        f"/api/v1/devices/{dev_id}/permissions",
        json={"permissions": [{"metric_code": "invalid_metric_xyz", "granted": True}]},
        headers=candidate1_headers,
    )
    assert bad_perm.status_code == 400

    # Disconnect device -> blocks sync
    disc = await client.post(f"/api/v1/devices/{dev_id}/disconnect", headers=candidate1_headers)
    assert disc.status_code == 200
    assert disc.json()["data"]["status"] == "disconnected"

    blocked_trigger = await client.post(f"/api/v1/devices/{dev_id}/sync", headers=candidate1_headers)
    assert blocked_trigger.status_code == 409

    blocked_batch = await client.post(
        "/api/v1/devices/sync/batches",
        json={
            "device_id": dev_id,
            "records": [
                {
                    "metric": "heart_rate",
                    "value": 70,
                    "unit": "bpm",
                    "measured_at": datetime.now(timezone.utc).isoformat(),
                    "source_record_id": f"disc-blk-{uuid.uuid4()}",
                }
            ],
        },
        headers=candidate1_headers,
    )
    assert blocked_batch.status_code == 409

    # Reconnect -> succeeds
    reconn = await client.post(f"/api/v1/devices/{dev_id}/reconnect", headers=candidate1_headers)
    assert reconn.status_code == 200
    assert reconn.json()["data"]["status"] == "connected"

    # Remove device -> hidden from active list and cannot sync
    rem = await client.delete(f"/api/v1/devices/{dev_id}", headers=candidate1_headers)
    assert rem.status_code == 200

    active_list = await client.get("/api/v1/devices", headers=candidate1_headers)
    assert active_list.status_code == 200
    assert all(d["id"] != dev_id for d in active_list.json()["data"])

    rem_batch = await client.post(
        "/api/v1/sync/batches",
        json={"device_id": dev_id, "records": []},
        headers=candidate1_headers,
    )
    assert rem_batch.status_code == 409


@pytest.mark.asyncio
async def test_device_authorization_and_caregiver_scoping(
    client: AsyncClient,
    candidate1_headers,
    caretaker1_headers,
    caretaker2_headers,
    admin_headers,
):
    create_res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "Candidate 1 ICE Smart",
            "route": "health_connect",
            "brand": "ICE",
            "model": "ICE Smart / ICE Fit",
        },
        headers=candidate1_headers,
    )
    assert create_res.status_code == 201
    dev_id = create_res.json()["data"]["id"]

    # Linked Caretaker 1 CAN read Candidate 1 devices, permissions, and sync runs
    ct1_list = await client.get(
        "/api/v1/devices?subject_id=usr-candidate-001", headers=caretaker1_headers
    )
    assert ct1_list.status_code == 200
    assert any(d["id"] == dev_id for d in ct1_list.json()["data"])

    assert (await client.get(f"/api/v1/devices/{dev_id}", headers=caretaker1_headers)).status_code == 200
    assert (await client.get(f"/api/v1/devices/{dev_id}/permissions", headers=caretaker1_headers)).status_code == 200
    assert (await client.get(f"/api/v1/devices/{dev_id}/sync-runs", headers=caretaker1_headers)).status_code == 200

    # Linked Caretaker 1 CANNOT remove or mutate Candidate 1's hardware device
    assert (
        await client.delete(f"/api/v1/devices/{dev_id}", headers=caretaker1_headers)
    ).status_code == 403
    assert (
        await client.put(
            f"/api/v1/devices/{dev_id}/permissions",
            json={"permissions": [{"metric_code": "heart_rate", "granted": False}]},
            headers=caretaker1_headers,
        )
    ).status_code == 403

    # Unlinked Caretaker 2 is DENIED on all Candidate 1 device endpoints (fixes prior IDOR)
    assert (
        await client.get("/api/v1/devices?subject_id=usr-candidate-001", headers=caretaker2_headers)
    ).status_code == 403
    assert (await client.get(f"/api/v1/devices/{dev_id}", headers=caretaker2_headers)).status_code == 403
    assert (
        await client.get(f"/api/v1/devices/{dev_id}/permissions", headers=caretaker2_headers)
    ).status_code == 403
    assert (
        await client.put(
            f"/api/v1/devices/{dev_id}/permissions",
            json={"permissions": [{"metric_code": "heart_rate", "granted": False}]},
            headers=caretaker2_headers,
        )
    ).status_code == 403
    assert (
        await client.get(f"/api/v1/devices/{dev_id}/sync-runs", headers=caretaker2_headers)
    ).status_code == 403
    assert (
        await client.delete(f"/api/v1/devices/{dev_id}", headers=caretaker2_headers)
    ).status_code == 403

    # Admin CAN inspect and clean up Candidate 1 device
    assert (
        await client.get("/api/v1/devices?subject_id=usr-candidate-001", headers=admin_headers)
    ).status_code == 200
    assert (
        await client.delete(f"/api/v1/devices/{dev_id}", headers=admin_headers)
    ).status_code == 200


@pytest.mark.asyncio
async def test_sync_batch_validation_alerts_timestamp_and_atomic_savepoints(
    client: AsyncClient, candidate1_headers
):
    # Connect an OMRON BLE Blood Pressure monitor supporting bp + heart_rate
    conn_res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "OMRON BLE Test Cuff",
            "route": "ble",
            "brand": "OMRON",
            "model": "Complete Blood Pressure Monitor",
            "permissions": ["bp", "heart_rate"],
        },
        headers=candidate1_headers,
    )
    assert conn_res.status_code == 201
    dev_id = conn_res.json()["data"]["id"]

    # Synthetic dev test batch posted to the corrected mobile endpoint alias (/devices/sync/batches)
    orig_bp_time = (datetime.now(timezone.utc) - timedelta(hours=2)).replace(microsecond=0)
    orig_hr_time = (datetime.now(timezone.utc) - timedelta(hours=1)).replace(microsecond=0)
    bp_rec_id = f"synthetic-bp-{uuid.uuid4()}"
    hr_rec_id = f"synthetic-hr-{uuid.uuid4()}"
    bad_bp_id = f"synthetic-badbp-{uuid.uuid4()}"

    batch_res = await client.post(
        "/api/v1/devices/sync/batches",
        headers={**candidate1_headers, "Idempotency-Key": f"idem-{uuid.uuid4()}"},
        json={
            "device_id": dev_id,
            "trigger": "manual",
            "records": [
                # 1. Valid critical BP -> must accept & trigger Alert
                {
                    "metric": "bp",
                    "value": {"systolic": 186, "diastolic": 122},
                    "unit": "mmHg",
                    "measured_at": orig_bp_time.isoformat(),
                    "source_record_id": bp_rec_id,
                    "quality": "synthetic_dev_test",
                },
                # 2. Invalid BP (systolic <= diastolic) -> must reject cleanly via savepoint
                {
                    "metric": "bp",
                    "value": {"systolic": 75, "diastolic": 110},
                    "unit": "mmHg",
                    "measured_at": orig_bp_time.isoformat(),
                    "source_record_id": bad_bp_id,
                },
                # 3. Implausible HR -> must reject via HealthService plausibility check
                {
                    "metric": "heart_rate",
                    "value": 550,
                    "unit": "BPM",
                    "measured_at": orig_hr_time.isoformat(),
                    "source_record_id": f"synthetic-implausible-{uuid.uuid4()}",
                },
                # 4. Unpermitted metric -> rejected as permission_denied
                {
                    "metric": "spo2",
                    "value": 98,
                    "unit": "%",
                    "measured_at": orig_hr_time.isoformat(),
                    "source_record_id": f"synthetic-spo2-{uuid.uuid4()}",
                },
                # 5. Bad timestamp -> rejected (never silently replaced with now)
                {
                    "metric": "heart_rate",
                    "value": 72,
                    "unit": "bpm",
                    "measured_at": "invalid-date-format",
                    "source_record_id": f"synthetic-badts-{uuid.uuid4()}",
                },
                # 6. Valid HR with unit synonym "BPM" -> normalized and accepted
                {
                    "metric": "heart_rate",
                    "value": 72,
                    "unit": "BPM",
                    "measured_at": orig_hr_time.isoformat(),
                    "source_record_id": hr_rec_id,
                },
            ],
        },
    )
    assert batch_res.status_code == 200
    body = batch_res.json()["data"]
    assert body["accepted"] == 2
    assert body["duplicates"] == 0
    assert body["alerts_triggered"] == 1
    reasons = {r["reason"] for r in body["rejected"]}
    assert {"reading_invalid", "implausible_value", "permission_denied", "invalid_timestamp"} == reasons

    # Verify DB state: timestamps preserved, canonical unit normalized, Alert created only for critical BP, bad BP not saved
    async with AsyncSessionLocal() as db:
        bp_row = (
            await db.execute(
                select(HealthReading).where(HealthReading.source_record_id == bp_rec_id)
            )
        ).scalar_one()
        assert bp_row.measured_at.replace(tzinfo=timezone.utc) == orig_bp_time

        hr_row = (
            await db.execute(
                select(HealthReading).where(HealthReading.source_record_id == hr_rec_id)
            )
        ).scalar_one()
        assert hr_row.unit == "bpm"

        bad_row = (
            await db.execute(
                select(HealthReading).where(HealthReading.source_record_id == bad_bp_id)
            )
        ).scalar_one_or_none()
        assert bad_row is None

        alert_row = (
            await db.execute(select(Alert).where(Alert.reading_id == bp_row.id))
        ).scalar_one_or_none()
        assert alert_row is not None
        assert alert_row.severity == "critical"

    # Cleanup test device
    await client.delete(f"/api/v1/devices/{dev_id}", headers=candidate1_headers)


@pytest.mark.asyncio
async def test_sync_batch_duplicates_and_idempotency(
    client: AsyncClient, candidate1_headers
):
    conn_res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "Xiaomi Band Dedup Test",
            "route": "health_connect",
            "brand": "Xiaomi",
            "model": "Smart Band 7/8/9 / Watch S1/S3",
        },
        headers=candidate1_headers,
    )
    assert conn_res.status_code == 201
    dev_id = conn_res.json()["data"]["id"]

    # Second device to confirm cross-device idempotency conflict protection
    dev2_res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "Amazfit Balance Dedup Test",
            "route": "health_connect",
            "brand": "Amazfit",
            "model": "GTR / GTS / Bip / Balance",
        },
        headers=candidate1_headers,
    )
    dev2_id = dev2_res.json()["data"]["id"]

    rec_id = f"dedup-steps-{uuid.uuid4()}"
    idem_key = f"batch-idem-{uuid.uuid4()}"
    now_iso = datetime.now(timezone.utc).isoformat()

    # Batch 1 contains an intra-batch duplicate source_record_id
    res1 = await client.post(
        "/api/v1/sync/batches",
        headers={**candidate1_headers, "Idempotency-Key": idem_key},
        json={
            "device_id": dev_id,
            "records": [
                {"metric": "steps", "value": 4200, "unit": "count", "measured_at": now_iso, "source_record_id": rec_id},
                {"metric": "steps", "value": 4200, "unit": "count", "measured_at": now_iso, "source_record_id": rec_id},
            ],
        },
    )
    assert res1.status_code == 200
    d1 = res1.json()["data"]
    assert d1["accepted"] == 1
    assert d1["duplicates"] == 1

    # Batch 2 with SAME Idempotency-Key replays cleanly without inserting
    res2 = await client.post(
        "/api/v1/sync/batches",
        headers={**candidate1_headers, "Idempotency-Key": idem_key},
        json={
            "device_id": dev_id,
            "records": [
                {"metric": "steps", "value": 4200, "unit": "count", "measured_at": now_iso, "source_record_id": rec_id},
            ],
        },
    )
    assert res2.status_code == 200
    assert res2.json()["data"]["idempotent_replay"] is True

    # Batch 3 with NEW Idempotency-Key but EXISTING source_record_id deduplicates at DB layer
    res3 = await client.post(
        "/api/v1/sync/batches",
        headers={**candidate1_headers, "Idempotency-Key": f"batch-idem-new-{uuid.uuid4()}"},
        json={
            "device_id": dev_id,
            "records": [
                {"metric": "steps", "value": 4200, "unit": "count", "measured_at": now_iso, "source_record_id": rec_id},
            ],
        },
    )
    assert res3.status_code == 200
    d3 = res3.json()["data"]
    assert d3["accepted"] == 0
    assert d3["duplicates"] == 1

    # Re-using idem_key on another device -> 409 conflict
    res_conflict = await client.post(
        "/api/v1/sync/batches",
        headers={**candidate1_headers, "Idempotency-Key": idem_key},
        json={"device_id": dev2_id, "records": []},
    )
    assert res_conflict.status_code == 409

    await client.delete(f"/api/v1/devices/{dev_id}", headers=candidate1_headers)
    await client.delete(f"/api/v1/devices/{dev2_id}", headers=candidate1_headers)


@pytest.mark.asyncio
async def test_garmin_supported_vs_unsupported_metrics_and_cloud_oauth_honesty(
    client: AsyncClient, candidate1_headers
):
    # Garmin Health Connect supports heart_rate, steps, sleep — NOT bp
    garmin_res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "Garmin Venu Test",
            "route": "health_connect",
            "brand": "Garmin",
            "model": "Venu / Forerunner / Fenix / Vivoactive",
            "permissions": ["heart_rate", "steps", "sleep", "bp"],
        },
        headers=candidate1_headers,
    )
    assert garmin_res.status_code == 201
    garmin = garmin_res.json()["data"]
    assert set(garmin["supported_metrics"]) == {"heart_rate", "steps", "sleep"}
    assert "bp" in garmin["unsupported_metrics"]

    now_iso = datetime.now(timezone.utc).isoformat()
    sync_res = await client.post(
        "/api/v1/sync/batches",
        json={
            "device_id": garmin["id"],
            "records": [
                {"metric": "steps", "value": 6500, "unit": "steps", "measured_at": now_iso, "source_record_id": f"g-steps-{uuid.uuid4()}"},
                {"metric": "sleep", "value": 430, "unit": "minutes", "measured_at": now_iso, "source_record_id": f"g-sleep-{uuid.uuid4()}"},
                {"metric": "bp", "value": {"systolic": 120, "diastolic": 80}, "unit": "mmHg", "measured_at": now_iso, "source_record_id": f"g-bp-{uuid.uuid4()}"},
            ],
        },
        headers=candidate1_headers,
    )
    assert sync_res.status_code == 200
    sdata = sync_res.json()["data"]
    assert sdata["accepted"] == 2
    assert len(sdata["rejected"]) == 1
    assert sdata["rejected"][0]["metric"] == "bp"

    # Manufacturer Cloud API without OAuth credentials returns requires_authorization honestly
    cloud_res = await client.post(
        "/api/v1/devices/connect",
        json={
            "display_name": "Fitbit Cloud Account",
            "route": "manufacturer_api",
            "brand": "Fitbit",
            "model": "Fitbit Cloud OAuth2 (Web API)",
            "platform": "cloud",
        },
        headers=candidate1_headers,
    )
    assert cloud_res.status_code == 201
    cloud_id = cloud_res.json()["data"]["id"]

    trig = await client.post(f"/api/v1/devices/{cloud_id}/sync", headers=candidate1_headers)
    assert trig.status_code == 202
    assert trig.json()["data"]["status"] == "requires_authorization"
    assert trig.json()["data"]["error_code"] == "oauth_not_configured"

    await client.delete(f"/api/v1/devices/{garmin['id']}", headers=candidate1_headers)
    await client.delete(f"/api/v1/devices/{cloud_id}", headers=candidate1_headers)
