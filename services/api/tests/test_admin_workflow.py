import uuid
import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_admin_add_candidate_alert_caretaker_and_candidate_ai(
    client: AsyncClient, admin_headers, caretaker1_headers
):
    email = f"cand_{uuid.uuid4().hex[:6]}@shms.health"
    # 1. Admin adds a new candidate assigned to Caretaker 1
    add_res = await client.post(
        "/api/v1/admin/candidates",
        json={
            "full_name": "Candidate 2",
            "contact": email,
            "password": "Candidate2#2026",
            "age": 65,
            "sex": "male",
            "condition": "Hypertension",
            "caretaker_ids": ["usr-caretaker-001"],
        },
        headers=admin_headers,
    )
    assert add_res.status_code == 201
    cand = add_res.json()["data"]
    assert cand["full_name"] == "Candidate 2"
    cand_id = cand["id"]

    # 2. Admin alerts Caretaker 1 for the new candidate
    alert_res = await client.post(
        "/api/v1/admin/alerts/caretaker",
        json={
            "candidate_id": cand_id,
            "caretaker_id": "usr-caretaker-001",
            "severity": "at_risk",
            "message": "Check morning blood pressure reading.",
        },
        headers=admin_headers,
    )
    assert alert_res.status_code == 201
    alert_data = alert_res.json()["data"]
    assert alert_data["candidate_name"] == "Candidate 2"
    assert any(c["id"] == "usr-caretaker-001" for c in alert_data["notified_caretakers"])

    # 3. Caretaker 1 sees the alert & can search Candidate 2
    search_res = await client.get(
        "/api/v1/family/patients/search?q=Candidate 2",
        headers=caretaker1_headers,
    )
    assert search_res.status_code == 200
    assert any(p["id"] == cand_id for p in search_res.json()["data"])

    notif_res = await client.get("/api/v1/notifications", headers=caretaker1_headers)
    assert notif_res.status_code == 200
    assert any(n["payload"].get("candidate_id") == cand_id for n in notif_res.json()["data"])

    # 4. Candidate 2 logs in with registered credentials and asks AI Assistant
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"contact": email, "password": "Candidate2#2026"},
    )
    assert login_res.status_code == 200
    login_data = login_res.json()["data"]
    assert login_data["full_name"] == "Candidate 2"

    cand_headers = {"Authorization": f"Bearer {login_data['access_token']}"}
    ai_res = await client.post(
        "/api/v1/ai/chat",
        json={"message": "Summarize my health", "language": "en"},
        headers=cand_headers,
    )
    assert ai_res.status_code == 200
    assert "120/80" in ai_res.json()["data"]["message"]
    assert "Candidate 2" not in ai_res.json()["data"]["message"]

    # Cleanup synthetic test candidate so live DB stays clean
    del_cand = await client.delete(f"/api/v1/admin/candidates/{cand_id}", headers=admin_headers)
    assert del_cand.status_code == 200


@pytest.mark.asyncio
async def test_alert_caretaker_isolation_and_caretaker_suggestion_flow(
    client: AsyncClient, admin_headers, candidate1_headers, caretaker1_headers, caretaker2_headers
):
    # Create an isolated Candidate 2 assigned ONLY to Caretaker 2
    cand2_email = f"cand2_iso_{uuid.uuid4().hex[:6]}@shms.health"
    add_c2 = await client.post(
        "/api/v1/admin/candidates",
        json={
            "full_name": "Candidate 2 Isolated",
            "contact": cand2_email,
            "password": "Candidate2#2026",
            "caretaker_ids": ["usr-caretaker-002"],
        },
        headers=admin_headers,
    )
    assert add_c2.status_code == 201
    cand2_id = add_c2.json()["data"]["id"]

    login_c2 = await client.post(
        "/api/v1/auth/login",
        json={"contact": cand2_email, "password": "Candidate2#2026"},
    )
    assert login_c2.status_code == 200
    cand2_headers = {"Authorization": f"Bearer {login_c2.json()['data']['access_token']}"}

    # Unassigned candidate without selected caretaker must be rejected (never broadcast to all caretakers)
    unassigned_email = f"cand_unassigned_{uuid.uuid4().hex[:6]}@shms.health"
    add_un = await client.post(
        "/api/v1/admin/candidates",
        json={"full_name": "Unassigned Cand", "contact": unassigned_email, "password": "Candidate3#2026"},
        headers=admin_headers,
    )
    assert add_un.status_code == 201
    un_id = add_un.json()["data"]["id"]
    bad_alert = await client.post(
        "/api/v1/admin/alerts/caretaker",
        json={"candidate_id": un_id, "severity": "at_risk", "message": "Should fail without caretaker"},
        headers=admin_headers,
    )
    assert bad_alert.status_code == 400

    # 1. Admin dispatches an alert for Candidate 1 targeting ONLY Caretaker 1
    unique_msg = f"BP spike for Candidate 1 ({uuid.uuid4().hex[:6]})"
    c1_alert_res = await client.post(
        "/api/v1/admin/alerts/caretaker",
        json={
            "candidate_id": "usr-candidate-001",
            "caretaker_id": "usr-caretaker-001",
            "severity": "critical",
            "message": unique_msg,
        },
        headers=admin_headers,
    )
    assert c1_alert_res.status_code == 201
    c1_alert_id = c1_alert_res.json()["data"]["alert_id"]

    # 2. Caretaker 1 sees the alert & notification; Caretaker 2 does NOT; Candidate 2 does NOT
    ct1_alerts = await client.get("/api/v1/health/alerts", headers=caretaker1_headers)
    assert ct1_alerts.status_code == 200
    assert any(a["id"] == c1_alert_id for a in ct1_alerts.json()["data"])

    ct2_alerts = await client.get("/api/v1/health/alerts", headers=caretaker2_headers)
    assert ct2_alerts.status_code == 200
    assert not any(a["id"] == c1_alert_id for a in ct2_alerts.json()["data"])

    c2_alerts = await client.get("/api/v1/health/alerts", headers=cand2_headers)
    assert c2_alerts.status_code == 200
    assert not any(a["id"] == c1_alert_id for a in c2_alerts.json()["data"])

    c2_notifs = await client.get("/api/v1/notifications", headers=cand2_headers)
    assert c2_notifs.status_code == 200
    assert not any(unique_msg in str(n["payload"]) for n in c2_notifs.json()["data"])

    # 3. Untargeted Caretaker 2 cannot send suggestion on Caretaker 1's alert (403)
    ct2_sug = await client.post(
        f"/api/v1/health/alerts/{c1_alert_id}/suggestion",
        json={"message": "Unauthorized suggestion"},
        headers=caretaker2_headers,
    )
    assert ct2_sug.status_code == 403

    # 4. Caretaker 1 sends a health suggestion message for Candidate 1
    suggestion_text = f"Rest for 20 minutes, drink water, and recheck BP ({uuid.uuid4().hex[:6]})."
    ct1_sug = await client.post(
        f"/api/v1/health/alerts/{c1_alert_id}/suggestion",
        json={"message": suggestion_text},
        headers=caretaker1_headers,
    )
    assert ct1_sug.status_code == 201
    sug_data = ct1_sug.json()["data"]
    assert sug_data["candidate_id"] == "usr-candidate-001"
    assert sug_data["suggestion"]["suggestion"] == suggestion_text

    # 5. Candidate 1 receives the suggestion in both notifications & alert suggestions; Candidate 2 does NOT
    c1_alerts = await client.get("/api/v1/health/alerts", headers=candidate1_headers)
    assert c1_alerts.status_code == 200
    matched = [a for a in c1_alerts.json()["data"] if a["id"] == c1_alert_id]
    assert len(matched) == 1
    assert any(s["suggestion"] == suggestion_text for s in matched[0]["suggestions"])

    c1_notifs = await client.get("/api/v1/notifications", headers=candidate1_headers)
    assert c1_notifs.status_code == 200
    assert any(
        n["type"] == "caregiver_suggestion"
        and n["payload"].get("alert_id") == c1_alert_id
        and n["payload"].get("message") == suggestion_text
        for n in c1_notifs.json()["data"]
    )

    c2_notifs_after = await client.get("/api/v1/notifications", headers=cand2_headers)
    assert c2_notifs_after.status_code == 200
    assert not any(suggestion_text in str(n["payload"]) for n in c2_notifs_after.json()["data"])

    # Candidate cannot self-post caretaker suggestion
    c1_self_sug = await client.post(
        f"/api/v1/health/alerts/{c1_alert_id}/suggestion",
        json={"message": "Self suggestion should be blocked"},
        headers=candidate1_headers,
    )
    assert c1_self_sug.status_code == 403

    # Test alert delete (caretaker2 blocked with 403; admin or caretaker1 allowed)
    ct2_del = await client.delete(f"/api/v1/health/alerts/{c1_alert_id}", headers=caretaker2_headers)
    assert ct2_del.status_code == 403
    ct1_del = await client.delete(f"/api/v1/health/alerts/{c1_alert_id}", headers=caretaker1_headers)
    assert ct1_del.status_code == 200

    # 6. Caretaker can proactively send an alert to their own assigned candidate (and blocked 403 from unassigned candidate)
    proactive_msg = f"Caretaker alert: recheck BP tonight ({uuid.uuid4().hex[:6]})"
    ct1_alert_cand1 = await client.post(
        "/api/v1/health/alerts/candidate",
        json={"candidate_id": "usr-candidate-001", "severity": "at_risk", "message": proactive_msg},
        headers=caretaker1_headers,
    )
    assert ct1_alert_cand1.status_code == 201
    proactive_alert_id = ct1_alert_cand1.json()["data"]["alert_id"]

    # Caretaker 1 attempting to alert unassigned Candidate 2 -> 403
    ct1_alert_cand2 = await client.post(
        "/api/v1/health/alerts/candidate",
        json={"candidate_id": cand2_id, "severity": "at_risk", "message": "Should fail"},
        headers=caretaker1_headers,
    )
    assert ct1_alert_cand2.status_code == 403

    # Candidate 1 sees Caretaker 1's proactive alert; Candidate 2 does NOT
    c1_alerts_pro = await client.get("/api/v1/health/alerts", headers=candidate1_headers)
    assert any(a["id"] == proactive_alert_id for a in c1_alerts_pro.json()["data"])
    c2_alerts_pro = await client.get("/api/v1/health/alerts", headers=cand2_headers)
    assert not any(a["id"] == proactive_alert_id for a in c2_alerts_pro.json()["data"])

    # Clean up proactive alert + temporary synthetic candidates created during test
    del_pro = await client.delete(f"/api/v1/health/alerts/{proactive_alert_id}", headers=caretaker1_headers)
    assert del_pro.status_code == 200

    # Clean up temporary synthetic candidates created during test
    del_c2 = await client.delete(f"/api/v1/admin/candidates/{cand2_id}", headers=admin_headers)
    assert del_c2.status_code == 200
    del_un = await client.delete(f"/api/v1/admin/candidates/{un_id}", headers=admin_headers)
    assert del_un.status_code == 200


@pytest.mark.asyncio
async def test_admin_caretaker_alert_enables_candidate_alert_and_optional_direct_notify(
    client: AsyncClient, admin_headers, caretaker1_headers
):
    from src.core.database import AsyncSessionLocal
    from src.core.models import FamilyLink, LinkPermission
    from sqlalchemy import delete, select

    cand_email = f"cand_relay_{uuid.uuid4().hex[:6]}@shms.health"
    add_res = await client.post(
        "/api/v1/admin/candidates",
        json={
            "full_name": "Candidate Relay Test",
            "contact": cand_email,
            "password": "CandidateRelay#2026",
            "caretaker_ids": ["usr-caretaker-001"],
        },
        headers=admin_headers,
    )
    assert add_res.status_code == 201
    cand_id = add_res.json()["data"]["id"]

    # Simulate legacy FamilyLink missing sos_alerts LinkPermission
    async with AsyncSessionLocal() as db:
        lnk = (
            await db.execute(
                select(FamilyLink).where(
                    FamilyLink.owner_id == cand_id,
                    FamilyLink.member_id == "usr-caretaker-001",
                )
            )
        ).scalar_one()
        await db.execute(delete(LinkPermission).where(LinkPermission.link_id == lnk.id))
        await db.commit()

    # Admin alerts Caretaker 1 and sets also_alert_candidate=True
    alert_res = await client.post(
        "/api/v1/admin/alerts/caretaker",
        json={
            "candidate_id": cand_id,
            "caretaker_id": "usr-caretaker-001",
            "severity": "critical",
            "message": "High BP reading flagged by admin",
            "also_alert_candidate": True,
        },
        headers=admin_headers,
    )
    assert alert_res.status_code == 201
    assert alert_res.json()["data"]["also_alerted_candidate"] is True

    # Caretaker 1 can now alert that Candidate too (permissions restored automatically)
    ct_to_cand = await client.post(
        "/api/v1/health/alerts/candidate",
        json={
            "candidate_id": cand_id,
            "severity": "critical",
            "message": "Please sit down and recheck blood pressure now.",
        },
        headers=caretaker1_headers,
    )
    assert ct_to_cand.status_code == 201
    assert ct_to_cand.json()["data"]["candidate_id"] == cand_id

    # Candidate received notifications from both admin direct flag and caretaker alert
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"contact": cand_email, "password": "CandidateRelay#2026"},
    )
    cand_headers = {"Authorization": f"Bearer {login_res.json()['data']['access_token']}"}
    cand_notifs = await client.get("/api/v1/notifications", headers=cand_headers)
    assert cand_notifs.status_code == 200
    kinds = [n["payload"].get("kind") for n in cand_notifs.json()["data"]]
    assert "admin_alert" in kinds
    assert "caretaker_alert" in kinds

    del_res = await client.delete(f"/api/v1/admin/candidates/{cand_id}", headers=admin_headers)
    assert del_res.status_code == 200


@pytest.mark.asyncio
async def test_admin_create_caretaker_and_rbac(
    client: AsyncClient, admin_headers, caretaker1_headers, candidate1_headers
):
    from sqlalchemy import delete, select
    from src.core.database import AsyncSessionLocal
    from src.core.models import AuditLog, Consent, FamilyLink, LinkPermission, User, UserProfile, UserRole, UserSetting

    ct_email = f"ct_{uuid.uuid4().hex[:6]}@shms.health"
    payload = {
        "full_name": "Caretaker Production",
        "contact": ct_email,
        "password": "CaretakerPass#2026",
        "candidate_ids": ["usr-candidate-001"],
    }

    # Non-admins cannot create caretakers
    assert (await client.post("/api/v1/admin/caretakers", json=payload, headers=caretaker1_headers)).status_code == 403
    assert (await client.post("/api/v1/admin/caretakers", json=payload, headers=candidate1_headers)).status_code == 403

    # Admin creates caretaker cleanly
    res = await client.post("/api/v1/admin/caretakers", json=payload, headers=admin_headers)
    assert res.status_code == 201
    ct_data = res.json()["data"]
    ct_id = ct_data["id"]
    assert ct_data["role"] == "caregiver"
    assert any(c["id"] == "usr-candidate-001" for c in ct_data["candidates"])

    # Appears in admin caretakers list & can authenticate
    list_res = await client.get("/api/v1/admin/caretakers", headers=admin_headers)
    assert list_res.status_code == 200
    assert any(c["id"] == ct_id for c in list_res.json()["data"])

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"contact": ct_email, "password": "CaretakerPass#2026"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["data"]["role"] == "caregiver"

    # Cleanup created caretaker
    async with AsyncSessionLocal() as db:
        lnks = (await db.execute(select(FamilyLink).where(FamilyLink.member_id == ct_id))).scalars().all()
        for lnk in lnks:
            await db.execute(delete(LinkPermission).where(LinkPermission.link_id == lnk.id))
            await db.delete(lnk)
        await db.execute(delete(AuditLog).where(AuditLog.subject_id == ct_id))
        await db.execute(delete(Consent).where(Consent.user_id == ct_id))
        await db.execute(delete(UserSetting).where(UserSetting.user_id == ct_id))
        await db.execute(delete(UserRole).where(UserRole.user_id == ct_id))
        await db.execute(delete(UserProfile).where(UserProfile.user_id == ct_id))
        await db.execute(delete(User).where(User.id == ct_id))
        await db.commit()
