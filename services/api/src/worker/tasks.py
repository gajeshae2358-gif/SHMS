import asyncio
import logging
from datetime import datetime, timezone, timedelta, date
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, and_
from src.core.database import AsyncSessionLocal
from src.core.models import HealthReading, ReadingAggregate, DoseEvent, MedicationSchedule, Notification

logger = logging.getLogger("worker")

async def roll_up_daily_aggregates():
    """
    Computes min, max, avg for readings grouped by user, metric, and date.
    Maintains fast analytics for 7d/30d/90d dashboards.
    """
    async with AsyncSessionLocal() as db:
        today = date.today()
        # Find readings from past 24h
        q = (
            select(
                HealthReading.user_id,
                HealthReading.metric_code,
                func.count(HealthReading.id).label("n"),
                func.min(HealthReading.value_num).label("min_v"),
                func.max(HealthReading.value_num).label("max_v"),
                func.avg(HealthReading.value_num).label("avg_v")
            )
            .where(HealthReading.value_num.isnot(None))
            .group_by(HealthReading.user_id, HealthReading.metric_code)
        )
        res = await db.execute(q)
        rows = res.all()
        for r in rows:
            agg = ReadingAggregate(
                user_id=r.user_id,
                metric_code=r.metric_code,
                day=today,
                n=r.n,
                min_v=r.min_v,
                max_v=r.max_v,
                avg_v=round(float(r.avg_v), 2) if r.avg_v else None,
                last_at=datetime.now(timezone.utc)
            )
            await db.merge(agg)
        await db.commit()
        logger.info(f"Aggregated {len(rows)} metric summaries for date {today}")

async def check_medication_reminders():
    """
    Checks upcoming due dose events within the next 30 minutes and dispatches in-app notification.
    """
    async with AsyncSessionLocal() as db:
        now = datetime.now(timezone.utc)
        window = now + timedelta(minutes=30)
        q = select(DoseEvent).where(
            DoseEvent.status == "scheduled",
            DoseEvent.due_at <= window,
            DoseEvent.due_at >= now - timedelta(hours=2)
        )
        res = await db.execute(q)
        due_events = res.scalars().all()
        for ev in due_events:
            notif = Notification(
                user_id=ev.user_id,
                category="medication_reminder",
                title={"en": "Medication Due", "ta": "மருந்து நேரம்"},
                body={
                    "en": "Your scheduled medication dose is due. Please take your prescribed medicine with water.",
                    "ta": "உங்கள் மருந்து உட்கொள்ள வேண்டிய நேரம் வந்துவிட்டது. பரிந்துரைக்கப்பட்ட மருந்தை எடுத்துக்கொள்ளவும்."
                },
                deep_link=f"/medications/{ev.id}"
            )
            db.add(notif)
        await db.commit()
        logger.info(f"Dispatched {len(due_events)} medication reminders")

async def worker_loop(poll_interval_s: int = 60):
    logger.info("Background worker loop started...")
    while True:
        try:
            await check_medication_reminders()
            await roll_up_daily_aggregates()
        except Exception as e:
            logger.error(f"Worker task error: {e}", exc_info=True)
        await asyncio.sleep(poll_interval_s)

if __name__ == "__main__":
    asyncio.run(worker_loop(30))

