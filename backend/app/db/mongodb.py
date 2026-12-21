"""Async MongoDB connection management via Motor."""

from __future__ import annotations

import logging
from typing import Any

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.errors import PyMongoError

from app.config import get_settings
from app.core.exceptions import ConfigurationError, ExternalServiceError

logger = logging.getLogger(__name__)


class MongoManager:
    """Manages lifecycle and indexes for MongoDB collections."""

    def __init__(self) -> None:
        self._client: AsyncIOMotorClient | None = None
        self._db: AsyncIOMotorDatabase | None = None
        self._connected: bool = False
        self._last_error: str | None = None

    @property
    def connected(self) -> bool:
        return self._connected and self._db is not None

    @property
    def last_error(self) -> str | None:
        return self._last_error

    async def connect(self) -> None:
        settings = get_settings()
        if not settings.is_mongodb_configured:
            self._connected = False
            self._last_error = "MONGODB_URI is not configured."
            logger.warning("MONGODB_URI is not set. Database endpoints will return HTTP 503 until configured.")
            return

        try:
            self._client = AsyncIOMotorClient(
                settings.mongodb_uri,
                serverSelectionTimeoutMS=5000,
                connectTimeoutMS=5000,
            )
            self._db = self._client[settings.mongodb_db_name]
            await self._client.admin.command("ping")
            await self._ensure_indexes()
            self._connected = True
            self._last_error = None
            logger.info("Connected to MongoDB database '%s'.", settings.mongodb_db_name)
        except PyMongoError as exc:
            self._connected = False
            self._last_error = str(exc)
            logger.error("Failed to connect to MongoDB: %s", exc)

    async def disconnect(self) -> None:
        if self._client is not None:
            self._client.close()
        self._client = None
        self._db = None
        self._connected = False

    def get_db(self) -> AsyncIOMotorDatabase:
        settings = get_settings()
        if not settings.is_mongodb_configured:
            raise ConfigurationError(
                "MONGODB_URI is not configured. Set MONGODB_URI in your .env file to enable persistent storage.",
                details={"missing_env": "MONGODB_URI"},
            )
        if self._db is None or not self._connected:
            raise ExternalServiceError(
                f"MongoDB is currently unavailable: {self._last_error or 'not connected'}.",
                status_code=503,
                error_code="database_unavailable",
            )
        return self._db

    async def ping(self) -> dict[str, Any]:
        settings = get_settings()
        if not settings.is_mongodb_configured:
            return {"status": "unconfigured", "detail": "MONGODB_URI is not set."}
        if self._client is None:
            return {"status": "disconnected", "detail": self._last_error or "Client not initialized."}
        try:
            await self._client.admin.command("ping")
            self._connected = True
            self._last_error = None
            return {"status": "ok", "database": settings.mongodb_db_name}
        except PyMongoError as exc:
            self._connected = False
            self._last_error = str(exc)
            return {"status": "error", "detail": str(exc)}

    async def _ensure_indexes(self) -> None:
        assert self._db is not None
        await self._db.users.create_indexes([
            IndexModel([("email", ASCENDING)], unique=True),
        ])
        await self._db.github_tokens.create_indexes([
            IndexModel([("user_id", ASCENDING)], unique=True),
        ])
        await self._db.repositories.create_indexes([
            IndexModel([("owner_id", ASCENDING), ("created_at", DESCENDING)]),
            IndexModel([("owner_id", ASCENDING), ("full_name", ASCENDING)], unique=True),
        ])
        await self._db.repo_files.create_indexes([
            IndexModel([("repo_id", ASCENDING), ("path", ASCENDING)], unique=True),
            IndexModel([("repo_id", ASCENDING), ("language", ASCENDING)]),
        ])
        await self._db.code_chunks.create_indexes([
            IndexModel([("repo_id", ASCENDING), ("chunk_id", ASCENDING)], unique=True),
            IndexModel([("repo_id", ASCENDING), ("file_path", ASCENDING)]),
            IndexModel([("owner_id", ASCENDING), ("repo_id", ASCENDING)]),
        ])
        await self._db.indexing_jobs.create_indexes([
            IndexModel([("repo_id", ASCENDING), ("started_at", DESCENDING)]),
            IndexModel([("owner_id", ASCENDING), ("started_at", DESCENDING)]),
        ])
        await self._db.chat_sessions.create_indexes([
            IndexModel([("owner_id", ASCENDING), ("repo_id", ASCENDING), ("updated_at", DESCENDING)]),
        ])
        await self._db.chat_messages.create_indexes([
            IndexModel([("session_id", ASCENDING), ("created_at", ASCENDING)]),
            IndexModel([("repo_id", ASCENDING), ("created_at", DESCENDING)]),
        ])
        await self._db.retrieval_logs.create_indexes([
            IndexModel([("owner_id", ASCENDING), ("created_at", DESCENDING)]),
            IndexModel([("repo_id", ASCENDING), ("created_at", DESCENDING)]),
        ])
        await self._db.repo_graphs.create_indexes([
            IndexModel([("repo_id", ASCENDING)], unique=True),
        ])
        await self._db.summaries.create_indexes([
            IndexModel([("repo_id", ASCENDING), ("target_type", ASCENDING), ("target_key", ASCENDING)], unique=True),
        ])
        await self._db.evaluation_runs.create_indexes([
            IndexModel([("owner_id", ASCENDING), ("created_at", DESCENDING)]),
            IndexModel([("repo_id", ASCENDING), ("created_at", DESCENDING)]),
        ])
        await self._db.vector_chunks.create_indexes([
            IndexModel([("repo_id", ASCENDING), ("chunk_id", ASCENDING)], unique=True),
            IndexModel([("repo_id", ASCENDING), ("owner_id", ASCENDING)]),
            IndexModel([("repo_id", ASCENDING), ("owner_id", ASCENDING), ("file_path", ASCENDING)]),
            IndexModel([("repo_id", ASCENDING), ("owner_id", ASCENDING), ("language", ASCENDING)]),
        ])


mongo_manager = MongoManager()


def get_database() -> AsyncIOMotorDatabase:
    return mongo_manager.get_db()
