import uuid
from datetime import datetime, timezone, timedelta, date
from typing import Optional, Dict, Any, List, Union, Tuple
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, func, and_
from src.core.models import (
    HealthReading, MetricType, ReferenceRule, Alert, ReadingAggregate, User, AuditLog
)
from src.core.exceptions import AppException
from fastapi import status

class HealthService:
    @staticmethod
    async def evaluate_reading(db: AsyncSession, metric_code: str, value_num: Optional[float], value_json: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        """
        Evaluates a reading against active reference rules and returns status classification:
        - normal
        - at_risk
        - critical
        - insufficient_data
        """
        q = select(ReferenceRule).where(ReferenceRule.metric_code == metric_code, ReferenceRule.active == True)
        res = await db.execute(q)
        rule = res.scalar_one_or_none()
        if not rule:
            return {"status": "insufficient_data", "rule_id": None, "rule_version": None, "message": "No active clinical rule configured."}

        defn = rule.definition
        # Default status
        res_status = "normal"
        msg = "Reading within normal reference range."

        if metric_code == "bp" and value_json:
            sys = value_json.get("systolic", 0)
            dia = value_json.get("diastolic", 0)
            if sys >= defn.get("critical_systolic", 180) or dia >= defn.get("critical_diastolic", 120):
                res_status = "critical"
                msg = f"Critical Blood Pressure detected: {sys}/{dia} mmHg. Immediate attention recommended."
            elif sys >= defn.get("at_risk_systolic", 140) or dia >= defn.get("at_risk_diastolic", 90):
                res_status = "at_risk"
                msg = f"Elevated Blood Pressure: {sys}/{dia} mmHg outside target range."
            elif sys < defn.get("low_systolic", 90) or dia < defn.get("low_diastolic", 60):
                res_status = "at_risk"
                msg = f"Low Blood Pressure: {sys}/{dia} mmHg."

        elif metric_code == "heart_rate" and value_num is not None:
            if value_num > defn.get("critical_high", 140) or value_num < defn.get("critical_low", 40):
                res_status = "critical"
                msg = f"Critical Heart Rate: {value_num} BPM."
            elif value_num > defn.get("normal_max", 100) or value_num < defn.get("normal_min", 60):
                res_status = "at_risk"
                msg = f"Abnormal Heart Rate: {value_num} BPM outside normal range (60-100 BPM)."

        elif metric_code == "spo2" and value_num is not None:
            if value_num < defn.get("critical_low", 90):
                res_status = "critical"
                msg = f"Critical Oxygen Saturation (SpO2): {value_num}%. Prompt medical evaluation advised."
            elif value_num < defn.get("normal_min", 95):
                res_status = "at_risk"
                msg = f"Low Oxygen Saturation (SpO2): {value_num}%."

        elif metric_code == "body_temp" and value_num is not None:
            if value_num >= defn.get("critical_high", 39.5) or value_num <= defn.get("critical_low", 35.0):
                res_status = "critical"
                msg = f"Critical Temperature: {value_num}°C."
            elif value_num >= defn.get("normal_max", 37.5):
                res_status = "at_risk"
                msg = f"Fever: {value_num}°C above standard resting range."

        elif metric_code == "glucose" and value_num is not None:
            if value_num > defn.get("critical_high", 300) or value_num < defn.get("critical_low", 50):
                res_status = "critical"
                msg = f"Critical Blood Glucose: {value_num} mg/dL."
            elif value_num > defn.get("normal_max", 140) or value_num < defn.get("normal_min", 70):
                res_status = "at_risk"
                msg = f"Blood Glucose: {value_num} mg/dL outside standard target range."

        elif metric_code == "respiratory_rate" and value_num is not None:
            if value_num > defn.get("critical_high", 28) or value_num < defn.get("critical_low", 8):
                res_status = "critical"
                msg = f"Critical Respiratory Rate: {value_num} breaths/min."
            elif value_num > defn.get("normal_max", 20) or value_num < defn.get("normal_min", 12):
                res_status = "at_risk"
                msg = f"Abnormal Respiratory Rate: {value_num} breaths/min."

        return {
            "status": res_status,
            "rule_id": rule.id,
            "rule_version": rule.version,
            "message": msg
        }

    @staticmethod
    async def record_reading(
        db: AsyncSession,
        user_id: str,
        metric: str,
        value: Union[float, int, Dict[str, Any]],
        unit: str,
        measured_at: Optional[datetime] = None,
        source_type: str = "manual",
        device_id: Optional[str] = None,
        source_record_id: Optional[str] = None,
        origin_app: Optional[str] = None,
        quality: Optional[str] = None,
        entered_by: Optional[str] = None,
        note: Optional[str] = None,
        tz_offset_min: int = 330,
        commit: bool = True
    ) -> Tuple[HealthReading, Dict[str, Any]]:
        # Validate metric
        m_res = await db.execute(select(MetricType).where(MetricType.code == metric))
        metric_def = m_res.scalar_one_or_none()
        if not metric_def:
            raise AppException(code="unknown_metric", message=f"Metric '{metric}' is not supported.", status_code=status.HTTP_400_BAD_REQUEST)

        # Parse and validate value
        val_num = None
        val_json = None
        plausibility = metric_def.plausibility or {}
        p_min = plausibility.get("min")
        p_max = plausibility.get("max")

        if metric == "bp":
            if not isinstance(value, dict):
                raise AppException(code="invalid_reading", message="Blood pressure requires a {systolic, diastolic} object.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            systolic = value.get("systolic")
            diastolic = value.get("diastolic")
            if systolic is None or diastolic is None or isinstance(systolic, bool) or isinstance(diastolic, bool):
                raise AppException(code="invalid_reading", message="Blood pressure requires numeric systolic and diastolic values.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            try:
                sys_val = float(systolic)
                dia_val = float(diastolic)
            except (TypeError, ValueError):
                raise AppException(code="invalid_reading", message="Blood pressure requires numeric systolic and diastolic values.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            if sys_val <= dia_val:
                raise AppException(
                    code="reading_invalid",
                    message="Systolic value must be higher than diastolic.",
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    details=[{"field": "value.systolic", "message": "Systolic <= diastolic"}]
                )
            if p_min is not None and (sys_val < p_min or dia_val < p_min):
                raise AppException(code="implausible_value", message=f"Blood pressure {sys_val}/{dia_val} is implausibly low.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            if p_max is not None and (sys_val > p_max or dia_val > p_max):
                raise AppException(code="implausible_value", message=f"Blood pressure {sys_val}/{dia_val} is implausibly high.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            val_json = {"systolic": sys_val, "diastolic": dia_val}
        elif isinstance(value, dict):
            if metric in ("heart_rate", "spo2", "body_temp", "glucose", "steps", "sleep", "respiratory_rate"):
                raise AppException(code="invalid_reading", message=f"Metric '{metric}' expects a numeric value.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            val_json = value
        else:
            if isinstance(value, bool):
                raise AppException(code="invalid_reading", message=f"Metric '{metric}' expects a numeric value.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            try:
                val_num = float(value)
            except (TypeError, ValueError):
                raise AppException(code="invalid_reading", message=f"Metric '{metric}' expects a numeric value.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            if plausibility:
                if p_min is not None and val_num < p_min:
                    raise AppException(code="implausible_value", message=f"Value {val_num} is implausibly low for {metric}.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
                if p_max is not None and val_num > p_max:
                    raise AppException(code="implausible_value", message=f"Value {val_num} is implausibly high for {metric}.", status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)

        if source_record_id:
            dup_q = select(HealthReading).where(
                HealthReading.user_id == user_id,
                HealthReading.metric_code == metric,
                HealthReading.source_type == source_type,
                HealthReading.source_record_id == source_record_id
            )
            dup_res = await db.execute(dup_q)
            existing = dup_res.scalar_one_or_none()
            if existing:
                eval_res = await HealthService.evaluate_reading(db, metric, existing.value_num, existing.value_json)
                return existing, eval_res

        meas_time = measured_at or datetime.now(timezone.utc)
        reading = HealthReading(
            user_id=user_id,
            metric_code=metric,
            measured_at=meas_time,
            tz_offset_min=tz_offset_min,
            value_num=val_num,
            value_json=val_json,
            unit=unit,
            source_type=source_type,
            device_id=device_id,
            source_record_id=source_record_id,
            origin_app=origin_app,
            quality=quality,
            entered_by=entered_by
        )
        db.add(reading)
        await db.flush()

        # Evaluate clinical rules
        eval_result = await HealthService.evaluate_reading(db, metric, val_num, val_json)
        
        # If abnormal, create Alert
        if eval_result["status"] in ["at_risk", "critical"]:
            alert = Alert(
                user_id=user_id,
                reading_id=reading.id,
                rule_id=eval_result["rule_id"],
                severity=eval_result["status"],
                message={"en": eval_result["message"], "ta": eval_result["message"]},
                status="open"
            )
            db.add(alert)
            await db.flush()

        if commit:
            await db.commit()
            await db.refresh(reading)
        return reading, eval_result

