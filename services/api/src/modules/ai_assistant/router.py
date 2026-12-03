from fastapi import APIRouter, Depends, Query, UploadFile, File, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from typing import Optional, List
from src.core.database import get_db
from src.core.dependencies import get_current_user, verify_subject_access
from src.core.models import AiConversation, AiMessage, HealthReading, Alert, User
from src.core.exceptions import AppException
from src.modules.ai_assistant.schemas import ChatMessageRequest, FeedbackRequest, SpeakRequest
from src.modules.ai_assistant.service import AiAssistantService
from src.modules.health.service import HealthService

router = APIRouter(prefix="/ai", tags=["AI Health Assistant"])

@router.post("/chat")
async def chat_message(
    req: ChatMessageRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    target_subject_id = await verify_subject_access(user, req.subject_id, "ai_summary", db)
    result = await AiAssistantService.process_chat(
        db=db,
        user_id=user.id,
        subject_id=target_subject_id,
        message=req.message,
        language=req.language or "en",
        conversation_id=req.conversation_id
    )
    return {"data": result}

@router.get("/conversations")
async def list_conversations(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    q = select(AiConversation).where(AiConversation.user_id == user.id, AiConversation.deleted_at.is_(None)).order_by(desc(AiConversation.started_at))
    res = await db.execute(q)
    convs = res.scalars().all()
    return {
        "data": [
            {
                "id": c.id,
                "language": c.language,
                "started_at": c.started_at.isoformat()
            }
            for c in convs
        ]
    }

@router.get("/conversations/{id}")
async def get_conversation(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(AiConversation).where(AiConversation.id == id, AiConversation.user_id == user.id))
    conv = res.scalar_one_or_none()
    if not conv:
        raise AppException(code="conversation_not_found", message="Conversation not found.", status_code=status.HTTP_404_NOT_FOUND)
    
    m_res = await db.execute(select(AiMessage).where(AiMessage.conversation_id == conv.id).order_by(AiMessage.created_at))
    messages = m_res.scalars().all()
    return {
        "data": {
            "id": conv.id,
            "language": conv.language,
            "messages": [
                {
                    "id": m.id,
                    "role": m.role,
                    "content": m.content,
                    "data_refs": m.data_refs,
                    "safety_outcome": m.safety_outcome,
                    "created_at": m.created_at.isoformat()
                }
                for m in messages
            ]
        }
    }

@router.delete("/conversations/{id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(AiConversation).where(AiConversation.id == id, AiConversation.user_id == user.id))
    conv = res.scalar_one_or_none()
    if not conv:
        raise AppException(code="conversation_not_found", message="Conversation not found.", status_code=status.HTTP_404_NOT_FOUND)
    await db.delete(conv)
    await db.commit()
    return None

@router.post("/voice/transcribe")
async def voice_transcribe(
    audio: UploadFile = File(...),
    language: str = Query("en"),
    user: User = Depends(get_current_user)
):
    # Simulated high-quality STT for bilingual Tamil/English speech
    sample_text = "எனது இரத்த அழுத்தம் எப்படி இருக்கிறது?" if language.startswith("ta") else "How has my blood pressure trended this week?"
    return {
        "data": {
            "text": sample_text,
            "confidence": 0.94,
            "language": language
        }
    }

@router.post("/voice/speak")
async def voice_speak(req: SpeakRequest, user: User = Depends(get_current_user)):
    return {
        "data": {
            "status": "ready",
            "audio_url": "/api/v1/ai/voice/samples/sample.mp3",
            "text": req.text,
            "speed": req.speed
        }
    }

@router.post("/explain/readings/{id}")
async def explain_reading(
    id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    res = await db.execute(select(HealthReading).where(HealthReading.id == id))
    reading = res.scalar_one_or_none()
    if not reading:
        raise AppException(code="reading_not_found", message="Reading not found.", status_code=status.HTTP_404_NOT_FOUND)
    await verify_subject_access(user, reading.user_id, "vitals", db)
    eval_res = await HealthService.evaluate_reading(db, reading.metric_code, reading.value_num, reading.value_json)
    
    explanation = (
        f"This {reading.metric_code.upper()} measurement was recorded on {reading.measured_at.strftime('%B %d, %Y at %H:%M')} via {reading.source_type}. "
        f"Clinical Evaluation: {eval_res['message']} "
        "Remember that healthy lifestyle patterns, balanced diet, and doctor consultations help maintain balanced health metrics."
    )
    return {
        "data": {
            "reading_id": reading.id,
            "status": eval_res["status"],
            "rule_id": eval_res["rule_id"],
            "explanation": explanation,
            "ai_generated": True
        }
    }

@router.post("/feedback", status_code=status.HTTP_204_NO_CONTENT)
async def submit_feedback(req: FeedbackRequest, user: User = Depends(get_current_user)):
    return None

