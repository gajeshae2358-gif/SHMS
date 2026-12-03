import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_caregiver_allowed_consented_category(client: AsyncClient, caretaker1_headers):
    response = await client.get("/api/v1/health/readings?subject_id=usr-candidate-001", headers=caretaker1_headers)
    assert response.status_code == 200
    data = response.json()
    assert "data" in data
    assert "items" in data["data"]


@pytest.mark.asyncio
async def test_caregiver_denied_unconsented_category(client: AsyncClient, caretaker1_headers):
    # Caretaker 1 does not have 'nutrition' permission on Candidate 1 in seed
    response = await client.get("/api/v1/food/meals?subject_id=usr-candidate-001", headers=caretaker1_headers)
    assert response.status_code == 403
    err = response.json()
    assert err["error"]["code"] == "forbidden_scope"


@pytest.mark.asyncio
async def test_candidate_cannot_search_patients(client: AsyncClient, candidate1_headers):
    response = await client.get("/api/v1/family/patients/search?q=Candidate", headers=candidate1_headers)
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_admin_and_caretaker_can_search_patients(client: AsyncClient, admin_headers, caretaker1_headers):
    res_admin = await client.get("/api/v1/family/patients/search?q=Candidate", headers=admin_headers)
    assert res_admin.status_code == 200
    assert any(p["full_name"] == "Candidate 1" for p in res_admin.json()["data"])

    res_ct = await client.get("/api/v1/family/patients/search?q=Candidate", headers=caretaker1_headers)
    assert res_ct.status_code == 200
    assert any(p["full_name"] == "Candidate 1" for p in res_ct.json()["data"])


@pytest.mark.asyncio
async def test_non_admin_denied_admin_endpoints(client: AsyncClient, caretaker1_headers, candidate1_headers):
    res1 = await client.get("/api/v1/admin/users", headers=caretaker1_headers)
    assert res1.status_code == 403
    res2 = await client.get("/api/v1/admin/users", headers=candidate1_headers)
    assert res2.status_code == 403
