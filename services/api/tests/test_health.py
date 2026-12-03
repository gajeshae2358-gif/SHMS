import pytest
from datetime import datetime, timezone
from httpx import AsyncClient

@pytest.mark.asyncio
async def test_record_valid_heart_rate(client: AsyncClient, candidate1_headers):
    payload = {
        "metric": "heart_rate",
        "measured_at": datetime.now(timezone.utc).isoformat(),
        "value": 74.0,
        "unit": "bpm",
        "source_type": "manual"
    }
    response = await client.post("/api/v1/health/readings", json=payload, headers=candidate1_headers)
    assert response.status_code == 201
    data = response.json()["data"]
    assert data["value"] == 74.0
    assert data["metric"] == "heart_rate"
    assert data["status"]["status"] == "normal"

@pytest.mark.asyncio
async def test_bp_validation_systolic_must_exceed_diastolic(client: AsyncClient, candidate1_headers):
    # Invalid: systolic 80, diastolic 120
    payload = {
        "metric": "bp",
        "measured_at": datetime.now(timezone.utc).isoformat(),
        "value": {"systolic": 80, "diastolic": 120},
        "unit": "mmHg",
        "source_type": "manual"
    }
    response = await client.post("/api/v1/health/readings", json=payload, headers=candidate1_headers)
    assert response.status_code == 422
    err = response.json()
    assert "systolic" in str(err["error"]).lower()

@pytest.mark.asyncio
async def test_critical_alert_generation(client: AsyncClient, candidate1_headers):
    # HR >= 140 triggers critical rule
    payload = {
        "metric": "heart_rate",
        "measured_at": datetime.now(timezone.utc).isoformat(),
        "value": 155.0,
        "unit": "bpm",
        "source_type": "manual"
    }
    response = await client.post("/api/v1/health/readings", json=payload, headers=candidate1_headers)
    assert response.status_code == 201
    data = response.json()["data"]
    assert data["status"]["status"] == "critical"

@pytest.mark.asyncio
async def test_reading_idempotent_deduplication(client: AsyncClient, candidate1_headers):
    source_id = "device-rec-spo2-unique-01"
    now_iso = datetime.now(timezone.utc).isoformat()
    payload = {
        "metric": "spo2",
        "measured_at": now_iso,
        "value": 98.0,
        "unit": "percent",
        "source_type": "device",
        "source_record_id": source_id
    }
    # 1st post
    res1 = await client.post("/api/v1/health/readings", json=payload, headers=candidate1_headers)
    assert res1.status_code == 201
    id1 = res1.json()["data"]["id"]

    # 2nd post identical source_record_id
    res2 = await client.post("/api/v1/health/readings", json=payload, headers=candidate1_headers)
    assert res2.status_code == 201
    assert res2.json()["data"]["id"] == id1

@pytest.mark.asyncio
async def test_get_trends_and_summary(client: AsyncClient, candidate1_headers):
    # Daily summary
    res_summary = await client.get("/api/v1/health/summary/daily", headers=candidate1_headers)
    assert res_summary.status_code == 200
    summary = res_summary.json()["data"]
    assert "vitals" in summary
    assert "heart_rate" in summary["vitals"]

    # 7-day trend
    res_trend = await client.get("/api/v1/health/trends?metric=heart_rate&period=7d", headers=candidate1_headers)
    assert res_trend.status_code == 200
    trend = res_trend.json()["data"]
    assert "points" in trend
    assert trend["metric"] == "heart_rate"


@pytest.mark.asyncio
async def test_food_ai_text_and_meal_logging(client: AsyncClient, candidate1_headers):
    res_analyze = await client.post(
        "/api/v1/food/analyze-text",
        json={"query": "2 Idli and Sambar", "meal_type": "breakfast", "language": "en"},
        headers=candidate1_headers,
    )
    assert res_analyze.status_code == 200
    analyzed = res_analyze.json()["data"]
    assert analyzed["total_estimate"]["carbs_g"] > 0
    assert analyzed["total_estimate"]["kcal"] > 0
    assert len(analyzed["items"]) >= 2

    res_log = await client.post(
        "/api/v1/food/meals",
        json={"meal_type": "breakfast", "items": analyzed["items"]},
        headers=candidate1_headers,
    )
    assert res_log.status_code == 201
    meal_id = res_log.json()["data"]["id"]

    # Clean up test meal
    res_del = await client.delete(f"/api/v1/food/meals/{meal_id}", headers=candidate1_headers)
    assert res_del.status_code == 204
