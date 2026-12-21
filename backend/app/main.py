"""RepoPilot AI - FastAPI Application Entrypoint."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import analytics, auth, chat, github, health, repositories
from app.config import get_settings
from app.core.exceptions import RepoPilotError
from app.core.logging_config import setup_logging
from app.db.mongodb import mongo_manager
from app.services.qdrant_service import qdrant_service

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    setup_logging(debug=settings.debug)
    logger.info("Starting %s (%s)...", settings.app_name, settings.environment)
    await mongo_manager.connect()
    yield
    await mongo_manager.disconnect()
    qdrant_service.reset_client()
    logger.info("%s shut down cleanly.", settings.app_name)


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        description="AI-Powered Intelligent Repository Analysis & Codebase Understanding Platform",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
    )

    @app.exception_handler(RepoPilotError)
    async def handle_repopilot_error(_request: Request, exc: RepoPilotError):
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": exc.error_code,
                "message": exc.message,
                "details": exc.details,
            },
        )

    @app.get("/")
    async def root():
        return {
            "name": settings.app_name,
            "tagline": "Navigate Code. Understand Everything.",
            "docs_url": "/docs",
            "health_url": f"{settings.api_prefix}/health",
        }

    prefix = settings.api_prefix
    app.include_router(health.router, prefix=prefix)
    app.include_router(auth.router, prefix=prefix)
    app.include_router(github.router, prefix=prefix)
    app.include_router(repositories.router, prefix=prefix)
    app.include_router(chat.router, prefix=prefix)
    app.include_router(analytics.router, prefix=prefix)

    return app


app = create_app()
