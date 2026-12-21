"""Analytics dashboard routes."""

from typing import Any

from fastapi import APIRouter, Depends

from app.core.deps import get_current_user
from app.schemas.rag import AnalyticsOverviewResponse
from app.services import analytics_service

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("/overview", response_model=AnalyticsOverviewResponse)
async def analytics_overview(user: dict[str, Any] = Depends(get_current_user)):
    return await analytics_service.get_analytics_overview(user)
