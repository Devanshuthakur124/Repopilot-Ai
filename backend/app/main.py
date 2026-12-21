"""RepoPilot AI - FastAPI Application Entrypoint (supports optional single-service SPA serving)."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import analytics, auth, chat, github, health, repositories
from app.config import get_settings
from app.core.exceptions import RepoPilotError
from app.core.logging_config import setup_logging
from app.db.mongodb import mongo_manager
from app.services.qdrant_service import qdrant_service

logger = logging.getLogger(__name__)
STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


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

    prefix = settings.api_prefix
    app.include_router(health.router, prefix=prefix)
    app.include_router(auth.router, prefix=prefix)
    app.include_router(github.router, prefix=prefix)
    app.include_router(repositories.router, prefix=prefix)
    app.include_router(chat.router, prefix=prefix)
    app.include_router(analytics.router, prefix=prefix)

    # Serve built React SPA when packaged in the single-service container (./static)
    if (STATIC_DIR / "index.html").is_file():
        assets_dir = STATIC_DIR / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        static_root = STATIC_DIR.resolve()
        api_prefix_clean = prefix.strip("/")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str):
            # Never swallow missing API routes or OpenAPI docs into index.html
            if full_path == api_prefix_clean or full_path.startswith(f"{api_prefix_clean}/"):
                return JSONResponse(status_code=404, content={"error": "not_found", "message": "API route not found."})
            if full_path:
                candidate = (static_root / full_path).resolve()
                if candidate.is_relative_to(static_root) and candidate.is_file():
                    return FileResponse(str(candidate))
            return FileResponse(str(static_root / "index.html"))
    else:
        @app.get("/")
        async def root():
            return {
                "name": settings.app_name,
                "tagline": "Navigate Code. Understand Everything.",
                "docs_url": "/docs",
                "health_url": f"{settings.api_prefix}/health",
            }

    return app


app = create_app()
