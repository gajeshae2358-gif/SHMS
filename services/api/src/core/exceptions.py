import uuid
from typing import Optional, List, Dict, Any
from fastapi import Request, status
from fastapi.responses import JSONResponse

class AppException(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: Optional[List[Dict[str, Any]]] = None
    ):
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or []

def error_response(code: str, message: str, status_code: int, details: Optional[List[Dict[str, Any]]] = None, request_id: Optional[str] = None):
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "code": code,
                "message": message,
                "details": details or [],
                "request_id": request_id or str(uuid.uuid4())[:8]
            }
        }
    )

async def app_exception_handler(request: Request, exc: AppException):
    return error_response(
        code=exc.code,
        message=exc.message,
        status_code=exc.status_code,
        details=exc.details
    )

