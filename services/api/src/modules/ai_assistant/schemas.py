from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field

class ChatMessageRequest(BaseModel):
    message: str = Field(..., min_length=1)
    conversation_id: Optional[str] = None
    subject_id: Optional[str] = None
    language: Optional[str] = "en"

class FeedbackRequest(BaseModel):
    message_id: str
    rating: int = Field(..., ge=1, le=5)
    comment: Optional[str] = None

class SpeakRequest(BaseModel):
    text: str
    language: Optional[str] = "en"
    speed: Optional[float] = 1.0

