from typing import Optional, Dict, Any, List, Union
from datetime import datetime
from pydantic import BaseModel, Field

class ReadingCreateRequest(BaseModel):
    metric: str = Field(..., description="Metric code, e.g. bp, heart_rate, spo2, body_temp, glucose, steps, sleep")
    value: Union[float, int, Dict[str, Any]]
    unit: str
    measured_at: Optional[datetime] = None
    note: Optional[str] = None
    source_type: Optional[str] = "manual"
    source_record_id: Optional[str] = None
    subject_id: Optional[str] = None

class ReadingUpdateRequest(BaseModel):
    value: Optional[Union[float, int, Dict[str, Any]]] = None
    note: Optional[str] = None

class AlertAcknowledgeRequest(BaseModel):
    action: str = Field("acknowledge", description="acknowledge or snooze")
    snooze_minutes: Optional[int] = 60

class AlertSuggestionRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=1000, description="Health suggestion message from caretaker to alerted candidate")

class CaregiverAlertCandidateRequest(BaseModel):
    candidate_id: str
    severity: str = "at_risk"
    message: str = Field(..., min_length=2, max_length=1000)

