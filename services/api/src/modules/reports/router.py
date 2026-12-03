import hashlib
import json
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.database import get_db
from src.core.dependencies import get_current_user, get_user_roles, verify_subject_access
from src.core.exceptions import AppException
from src.core.models import DoseEvent, HealthReading, Report, ReportShare, User

router = APIRouter(tags=["Reports & Analytics"])


class ReportGenerateRequest(BaseModel):
    kind: str = "weekly"  # daily, weekly, monthly
    period_start: date
    period_end: date
    language: Optional[str] = "en"
    subject_id: Optional[str] = None


class ShareReportRequest(BaseModel):
    expires_in_hours: int = 48


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def _compute_period_metrics(
    db: AsyncSession,
    target_user_id: str,
    period_start: date,
    period_end: date,
) -> Dict[str, Any]:
    start_dt = datetime(period_start.year, period_start.month, period_start.day, 0, 0, tzinfo=timezone.utc)
    end_dt = datetime(period_end.year, period_end.month, period_end.day, 23, 59, 59, tzinfo=timezone.utc)

    readings_res = await db.execute(
        select(HealthReading)
        .where(
            HealthReading.user_id == target_user_id,
            HealthReading.measured_at >= start_dt,
            HealthReading.measured_at <= end_dt,
        )
        .order_by(desc(HealthReading.measured_at))
    )
    readings = readings_res.scalars().all()

    bp_days = len({r.measured_at.date() for r in readings if r.metric_code == "bp"})
    hr_samples = sum(1 for r in readings if r.metric_code == "heart_rate")

    doses_res = await db.execute(
        select(DoseEvent).where(
            DoseEvent.user_id == target_user_id,
            DoseEvent.due_at >= start_dt,
            DoseEvent.due_at <= end_dt,
        )
    )
    doses = doses_res.scalars().all()
    acted = [d for d in doses if d.status in ("taken", "skipped", "missed")]
    taken = sum(1 for d in acted if d.status == "taken")
    adherence_pct: Optional[float] = round((taken / len(acted)) * 100, 1) if acted else None

    total_days = max(1, (period_end - period_start).days + 1)
    if not readings and not doses:
        comp_status = "no_data"
    elif len(readings) >= total_days:
        comp_status = "high_completeness"
    else:
        comp_status = "partial"

    return {
        "completeness": {
            "bp_days": bp_days,
            "hr_samples": hr_samples,
            "total_readings": len(readings),
            "adherence_pct": adherence_pct,
            "status": comp_status,
        },
        "readings": [
            {
                "id": r.id,
                "metric": r.metric_code,
                "value": r.value_json if r.value_json is not None else r.value_num,
                "unit": r.unit,
                "source_type": r.source_type,
                "measured_at": r.measured_at.isoformat(),
            }
            for r in readings
        ],
    }


@router.get("/reports")
async def list_reports(
    subject_id: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target_user_id = await verify_subject_access(user, subject_id, "reports", db)
    q = select(Report).where(Report.user_id == target_user_id).order_by(desc(Report.created_at))
    res = await db.execute(q)
    reports = res.scalars().all()
    return {
        "data": [
            {
                "id": r.id,
                "kind": r.kind,
                "period_start": r.period_start.isoformat(),
                "period_end": r.period_end.isoformat(),
                "language": r.language,
                "completeness": r.completeness,
                "created_at": r.created_at.isoformat(),
            }
            for r in reports
        ]
    }


@router.post("/reports", status_code=status.HTTP_202_ACCEPTED)
async def generate_report(
    req: ReportGenerateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    roles = await get_user_roles(user.id, db)
    if "admin" not in roles and "caregiver" not in roles:
        raise AppException(
            code="forbidden_report_generation",
            message="Only administrators and caretakers can generate reports for candidates.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    if req.period_end < req.period_start:
        raise AppException(
            code="invalid_period",
            message="period_end must be on or after period_start.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    target_user_id = await verify_subject_access(user, req.subject_id, "reports", db)
    computed = await _compute_period_metrics(db, target_user_id, req.period_start, req.period_end)

    report = Report(
        user_id=target_user_id,
        kind=req.kind,
        period_start=req.period_start,
        period_end=req.period_end,
        language=req.language or "en",
        file_key=f"reports/{target_user_id}/{req.kind}_{req.period_start}.json",
        completeness=computed["completeness"],
    )
    db.add(report)
    await db.commit()
    await db.refresh(report)
    return {
        "data": {
            "report_id": report.id,
            "status": "completed",
            "completeness": report.completeness,
            "message": "Report generated successfully.",
        }
    }


@router.get("/reports/{id}")
async def get_report(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Report).where(Report.id == id))
    r = res.scalar_one_or_none()
    if not r:
        raise AppException(code="report_not_found", message="Report not found.", status_code=status.HTTP_404_NOT_FOUND)
    await verify_subject_access(user, r.user_id, "reports", db)
    return {
        "data": {
            "id": r.id,
            "kind": r.kind,
            "period_start": r.period_start.isoformat(),
            "period_end": r.period_end.isoformat(),
            "language": r.language,
            "completeness": r.completeness,
            "download_url": f"/api/v1/reports/{r.id}/download?format=file",
        }
    }


@router.get("/reports/{id}/download")
async def download_report(
    id: str,
    format: str = Query("metadata"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Report).where(Report.id == id))
    r = res.scalar_one_or_none()
    if not r:
        raise AppException(code="report_not_found", message="Report not found.", status_code=status.HTTP_404_NOT_FOUND)
    await verify_subject_access(user, r.user_id, "reports", db)

    filename = f"Health_Report_{r.kind}_{r.period_start}_{r.period_end}.json"
    computed = await _compute_period_metrics(db, r.user_id, r.period_start, r.period_end)
    report_bundle = {
        "report_id": r.id,
        "subject_id": r.user_id,
        "kind": r.kind,
        "period_start": r.period_start.isoformat(),
        "period_end": r.period_end.isoformat(),
        "language": r.language,
        "generated_at": r.created_at.isoformat(),
        "completeness": computed["completeness"],
        "readings": computed["readings"],
    }

    if format in ("file", "json"):
        return Response(
            content=json.dumps(report_bundle, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    return {
        "data": {
            "download_url": f"/api/v1/reports/{r.id}/download?format=file",
            "filename": filename,
            "report": report_bundle,
        }
    }


@router.post("/reports/{id}/shares", status_code=status.HTTP_201_CREATED)
async def share_report(
    id: str,
    req: ShareReportRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Report).where(Report.id == id))
    r = res.scalar_one_or_none()
    if not r:
        raise AppException(code="report_not_found", message="Report not found.", status_code=status.HTTP_404_NOT_FOUND)
    await verify_subject_access(user, r.user_id, "reports", db)

    raw_token = "shr-" + str(uuid.uuid4())[:16]
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires_at = datetime.now(timezone.utc) + timedelta(hours=req.expires_in_hours)

    share = ReportShare(
        report_id=r.id,
        token_hash=token_hash,
        expires_at=expires_at,
    )
    db.add(share)
    await db.commit()
    return {
        "data": {
            "share_token": raw_token,
            "share_url": f"/shared/{raw_token}",
            "expires_at": expires_at.isoformat(),
            "message": "Secure doctor share link generated.",
        }
    }


@router.get("/shared/{token}")
async def view_shared_report(token: str, db: AsyncSession = Depends(get_db)):
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    res = await db.execute(select(ReportShare).where(ReportShare.token_hash == token_hash))
    share = res.scalar_one_or_none()
    if not share or (share.revoked_at is not None) or (_ensure_utc(share.expires_at) < datetime.now(timezone.utc)):
        raise AppException(
            code="share_expired",
            message="Shared report link is expired or has been revoked.",
            status_code=status.HTTP_410_GONE,
        )

    share.access_count += 1
    await db.commit()

    r_res = await db.execute(select(Report).where(Report.id == share.report_id))
    r = r_res.scalar_one_or_none()
    return {
        "data": {
            "report_kind": r.kind,
            "period_start": r.period_start.isoformat(),
            "period_end": r.period_end.isoformat(),
            "completeness": r.completeness,
            "verified": True,
            "access_count": share.access_count,
        }
    }
