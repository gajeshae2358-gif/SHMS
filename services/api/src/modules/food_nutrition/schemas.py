from typing import Optional, List, Dict, Any
from datetime import datetime
from pydantic import BaseModel, Field

class MealItemDTO(BaseModel):
    label: str
    grams: float = Field(..., ge=1, le=2000)
    portion_confidence: Optional[float] = 0.8
    recognition_confidence: Optional[float] = 0.85
    user_corrected: Optional[bool] = False
    nutrients: Dict[str, float] = Field(default_factory=dict) # kcal, protein_g, fiber_g, carbs_g, fat_g

class ConfirmMealRequest(BaseModel):
    meal_type: Optional[str] = "lunch"
    eaten_at: Optional[datetime] = None
    subject_id: Optional[str] = None
    items: List[MealItemDTO]

class FoodTextAnalyzeRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=500, description="Dish name or meal description to analyze")
    meal_type: Optional[str] = "lunch"
    language: Optional[str] = "en"

class UpdateMealItemsRequest(BaseModel):
    items: List[MealItemDTO]

class GoalsRequest(BaseModel):
    goals: Dict[str, Any] # e.g. {"calories": 2000, "protein_g": 60, "fiber_g": 30, "steps": 8000}

