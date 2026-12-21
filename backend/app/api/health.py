"""Health and system readiness endpoints."""

from fastapi import APIRouter

from app.config import get_settings
from app.db.mongodb import mongo_manager
from app.services.embedding_service import embedding_service
from app.services.llm_service import llm_service
from app.services.qdrant_service import qdrant_service

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health_check():
    settings = get_settings()
    mongo_status = await mongo_manager.ping()
    qdrant_status = await qdrant_service.ping()
    return {
        "status": "ok" if mongo_status["status"] == "ok" and qdrant_status["status"] == "ok" else "degraded",
        "app": settings.app_name,
        "environment": settings.environment,
        "services": {
            "mongodb": mongo_status,
            "qdrant": qdrant_status,
            "groq": llm_service.status(),
            "embeddings": embedding_service.status(),
            "github_oauth": {"configured": settings.is_github_oauth_configured},
            "jwt": {"configured": settings.is_jwt_configured},
        },
    }
