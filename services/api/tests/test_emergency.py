import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_trigger_sos_event_deterministic(client: AsyncClient, candidate1_headers):
    payload = {
        "lat": 13.0827,
        "lng": 80.2707,
        "accuracy": 12.0,
        "location_age_s": 5
    }
    response = await client.post("/api/v1/emergency/sos", json=payload, headers=candidate1_headers)
    assert response.status_code == 202
    data = response.json()["data"]
    assert "sos_id" in data
    assert data["status"] in ["countdown", "sent"]
    assert len(data["deliveries"]) > 0
    assert data["deliveries"][0]["status"] == "delivered"


@pytest.mark.asyncio
async def test_cancel_sos_event(client: AsyncClient, candidate1_headers):
    res = await client.post("/api/v1/emergency/sos", json={}, headers=candidate1_headers)
    assert res.status_code == 202
    sos_id = res.json()["data"]["sos_id"]

    cancel_res = await client.post(f"/api/v1/emergency/sos/{sos_id}/cancel", headers=candidate1_headers)
    assert cancel_res.status_code == 200
    assert "cancelled" in cancel_res.json()["data"]["message"].lower()


@pytest.mark.asyncio
async def test_get_emergency_contacts(client: AsyncClient, candidate1_headers):
    response = await client.get("/api/v1/emergency/contacts", headers=candidate1_headers)
    assert response.status_code == 200
    contacts = response.json()["data"]
    assert isinstance(contacts, list)
    assert len(contacts) >= 1
    names = [c["name"] for c in contacts]
    assert any("caretaker" in n.lower() for n in names)
