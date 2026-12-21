"""End-to-end repository ingestion pipeline with incremental Git-SHA diffing and SSE progress."""

from __future__ import annotations

import asyncio
import logging
from collections import Counter
from datetime import datetime, timezone
from pathlib import PurePosixPath
from typing import Any

import httpx
from bson import ObjectId

from app.config import get_settings
from app.db.mongodb import get_database
from app.services import github_service
from app.services.chunking_service import CodeChunk, chunk_parsed_file
from app.services.embedding_service import embedding_service
from app.services.graph_service import rebuild_and_store_graph
from app.services.parser_service import detect_language, parser_service
from app.services.progress_bus import progress_bus
from app.services.vector_store_service import vector_store_service

logger = logging.getLogger(__name__)

EXCLUDED_DIRS = {
    "node_modules", "dist", "build", ".git", ".venv", "venv", "env", "__pycache__",
    ".next", ".nuxt", ".cache", "target", "out", "coverage", ".pytest_cache",
    ".mypy_cache", ".ruff_cache", "vendor", "bower_components", ".idea", ".vscode",
    "eggs", ".eggs", "wheels", "site-packages", "Pods",
}

EXCLUDED_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".svg", ".tiff",
    ".pdf", ".zip", ".tar", ".gz", ".rar", ".7z", ".whl", ".egg",
    ".exe", ".dll", ".so", ".dylib", ".bin", ".o", ".a", ".obj", ".class", ".jar", ".pyc", ".pyo",
    ".mp3", ".mp4", ".wav", ".avi", ".mov", ".webm",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".lock", ".min.js", ".min.css", ".map", ".pb", ".sqlite", ".db",
}

EXCLUDED_FILENAMES = {
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "cargo.lock",
    "composer.lock", "gemfile.lock", "uv.lock", ".ds_store", "thumbs.db",
}


def should_exclude_path(path: str, size_bytes: int, max_file_size: int) -> str | None:
    parts = PurePosixPath(path).parts
    if any(p in EXCLUDED_DIRS for p in parts[:-1]):
        return "excluded_directory"
    lower_name = PurePosixPath(path).name.lower()
    if lower_name in EXCLUDED_FILENAMES:
        return "lock_or_generated_file"
    if lower_name.endswith(".min.js") or lower_name.endswith(".min.css") or lower_name.endswith(".d.ts"):
        return "generated_file"
    suffix = PurePosixPath(path).suffix.lower()
    if suffix in EXCLUDED_EXTENSIONS:
        return "binary_or_asset"
    if size_bytes > max_file_size:
        return f"exceeds_file_size_limit ({size_bytes} bytes)"
    return None


async def _update_status(
    *,
    repo_id: str,
    job_id: ObjectId,
    status: str,
    progress_percent: int,
    stage: str,
    extra_job_fields: dict[str, Any] | None = None,
    error_message: str | None = None,
) -> None:
    db = get_database()
    now = datetime.now(timezone.utc)
    repo_set: dict[str, Any] = {
        "status": status,
        "progress_percent": progress_percent,
        "current_stage": stage,
        "updated_at": now,
    }
    if error_message is not None:
        repo_set["error_message"] = error_message
    elif status in {"fetching", "parsing", "embedding", "storing", "completed"}:
        repo_set["error_message"] = None

    job_set: dict[str, Any] = {
        "status": status,
        "progress_percent": progress_percent,
        "stage": stage,
    }
    if extra_job_fields:
        job_set.update(extra_job_fields)
    if error_message is not None:
        job_set["error_message"] = error_message

    await db.repositories.update_one({"_id": ObjectId(repo_id)}, {"$set": repo_set})
    await db.indexing_jobs.update_one({"_id": job_id}, {"$set": job_set})

    await progress_bus.publish(
        repo_id,
        {
            "repo_id": repo_id,
            "job_id": str(job_id),
            "status": status,
            "progress_percent": progress_percent,
            "stage": stage,
            "error_message": error_message,
            "metrics": extra_job_fields or {},
            "timestamp": now.isoformat(),
        },
    )


async def run_ingestion_job(*, repo_id: str, owner_id: str, incremental: bool = True, branch: str | None = None) -> None:
    """
    Execute full or incremental repository indexing:
      GitHub tree → SHA diff → blob fetch → Tree-sitter parse → semantic chunk
      → Sentence Transformers embeddings → Qdrant upsert → MongoDB persistence → dependency graph.
    """
    db = get_database()
    settings = get_settings()
    started_at = datetime.now(timezone.utc)
    mode = "incremental" if incremental else "full"

    repo_doc = await db.repositories.find_one({"_id": ObjectId(repo_id), "owner_id": owner_id})
    if not repo_doc:
        logger.warning("Ingestion aborted: repo %s not found.", repo_id)
        return

    active_branch = branch or repo_doc.get("selected_branch") or repo_doc["default_branch"]

    job_res = await db.indexing_jobs.insert_one({
        "repo_id": repo_id,
        "owner_id": owner_id,
        "status": "queued",
        "mode": mode,
        "progress_percent": 0,
        "stage": "Queued for indexing",
        "files_discovered": 0,
        "files_processed": 0,
        "files_added": 0,
        "files_modified": 0,
        "files_deleted": 0,
        "files_skipped": 0,
        "chunks_created": 0,
        "embeddings_stored": 0,
        "error_message": None,
        "started_at": started_at,
        "finished_at": None,
        "duration_seconds": None,
    })
    job_id = job_res.inserted_id

    try:
        token = await github_service.get_user_github_token(owner_id, allow_public_fallback=True)
        await _update_status(
            repo_id=repo_id,
            job_id=job_id,
            status="fetching",
            progress_percent=5,
            stage=f"Fetching repository tree for branch '{active_branch}'...",
        )

        gh_owner = repo_doc["github_owner"]
        gh_name = repo_doc["name"]
        tree, truncated = await github_service.fetch_repository_tree(
            owner=gh_owner,
            repo=gh_name,
            branch=active_branch,
            token=token,
        )

        blobs = [entry for entry in tree if entry.get("type") == "blob" and entry.get("path")]
        total_discovered = len(blobs)
        eligible: list[dict[str, Any]] = []
        skipped_records: list[dict[str, Any]] = []
        cumulative_size = 0

        for entry in blobs:
            path = entry["path"]
            size = int(entry.get("size", 0))
            reason = should_exclude_path(path, size, settings.max_file_size_bytes)
            if reason:
                skipped_records.append({
                    "repo_id": repo_id,
                    "owner_id": owner_id,
                    "path": path,
                    "sha": entry.get("sha", ""),
                    "size_bytes": size,
                    "language": detect_language(path),
                    "indexing_status": "skipped",
                    "skip_reason": reason,
                    "line_count": 0,
                    "chunk_count": 0,
                    "symbol_count": 0,
                    "imports_count": 0,
                    "symbols": [],
                    "imports": [],
                    "content": "",
                })
                continue
            if len(eligible) >= settings.max_files_per_repo:
                skipped_records.append({
                    "repo_id": repo_id,
                    "owner_id": owner_id,
                    "path": path,
                    "sha": entry.get("sha", ""),
                    "size_bytes": size,
                    "language": detect_language(path),
                    "indexing_status": "skipped",
                    "skip_reason": f"max_files_per_repo_reached ({settings.max_files_per_repo})",
                    "line_count": 0,
                    "chunk_count": 0,
                    "symbol_count": 0,
                    "imports_count": 0,
                    "symbols": [],
                    "imports": [],
                    "content": "",
                })
                continue
            if cumulative_size + size > settings.max_repo_size_bytes:
                skipped_records.append({
                    "repo_id": repo_id,
                    "owner_id": owner_id,
                    "path": path,
                    "sha": entry.get("sha", ""),
                    "size_bytes": size,
                    "language": detect_language(path),
                    "indexing_status": "skipped",
                    "skip_reason": "exceeds_repo_size_limit",
                    "line_count": 0,
                    "chunk_count": 0,
                    "symbol_count": 0,
                    "imports_count": 0,
                    "symbols": [],
                    "imports": [],
                    "content": "",
                })
                continue
            cumulative_size += size
            eligible.append(entry)

        # Determine incremental diff against previously indexed files
        existing_map: dict[str, str] = {}
        if incremental:
            existing_cursor = db.repo_files.find(
                {"repo_id": repo_id, "indexing_status": "indexed"},
                {"path": 1, "sha": 1, "_id": 0},
            )
            for doc in await existing_cursor.to_list(length=5000):
                existing_map[doc["path"]] = doc.get("sha", "")
        else:
            # Full re-index: wipe prior vectors & file/chunk docs for clean rebuild
            await vector_store_service.delete_repo_vectors(repo_id=repo_id, owner_id=owner_id)
            await db.repo_files.delete_many({"repo_id": repo_id})
            await db.code_chunks.delete_many({"repo_id": repo_id})

        current_eligible_paths = {e["path"] for e in eligible}
        deleted_paths = sorted(set(existing_map.keys()) - current_eligible_paths) if incremental else []
        to_add: list[dict[str, Any]] = []
        to_modify: list[dict[str, Any]] = []
        unchanged_count = 0

        for entry in eligible:
            p = entry["path"]
            sha = entry.get("sha", "")
            if p not in existing_map:
                to_add.append(entry)
            elif existing_map[p] != sha:
                to_modify.append(entry)
            else:
                unchanged_count += 1

        # Remove deleted/modified file records & Qdrant vectors first
        paths_to_purge = deleted_paths + [e["path"] for e in to_modify]
        if paths_to_purge:
            await vector_store_service.delete_file_vectors(repo_id=repo_id, owner_id=owner_id, file_paths=paths_to_purge)
            await db.code_chunks.delete_many({"repo_id": repo_id, "file_path": {"$in": paths_to_purge}})
        if deleted_paths:
            await db.repo_files.delete_many({"repo_id": repo_id, "path": {"$in": deleted_paths}})

        # Store skipped records metadata
        for sk in skipped_records[:300]:
            await db.repo_files.update_one(
                {"repo_id": repo_id, "path": sk["path"]},
                {"$set": sk},
                upsert=True,
            )

        work_items = to_add + to_modify
        await _update_status(
            repo_id=repo_id,
            job_id=job_id,
            status="fetching",
            progress_percent=18,
            stage=(
                f"Discovered {total_discovered} files "
                f"({len(to_add)} new, {len(to_modify)} modified, {len(deleted_paths)} removed, "
                f"{unchanged_count} unchanged, {len(skipped_records)} skipped)"
                + (" [tree truncated]" if truncated else "")
            ),
            extra_job_fields={
                "files_discovered": total_discovered,
                "files_added": len(to_add),
                "files_modified": len(to_modify),
                "files_deleted": len(deleted_paths),
                "files_skipped": len(skipped_records),
            },
        )

        # Fetch file contents concurrently with bounded semaphore
        sem = asyncio.Semaphore(settings.indexing_concurrency)
        fetched_files: list[tuple[dict[str, Any], str]] = []
        fetch_failures = 0

        async def _fetch_one(client: httpx.AsyncClient, entry: dict[str, Any]) -> None:
            nonlocal fetch_failures
            async with sem:
                content = await github_service.fetch_blob_content(
                    client,
                    owner=gh_owner,
                    repo=gh_name,
                    sha=entry["sha"],
                    token=token,
                    max_bytes=settings.max_file_size_bytes,
                )
                if content is not None:
                    fetched_files.append((entry, content))
                else:
                    fetch_failures += 1

        if work_items:
            if len(work_items) > 3:
                await _update_status(
                    repo_id=repo_id,
                    job_id=job_id,
                    status="fetching",
                    progress_percent=24,
                    stage=f"Downloading branch archive ({len(work_items)} files in 1 request)...",
                )
                try:
                    target_paths = {e["path"] for e in work_items}
                    archive_map = await github_service.fetch_repository_archive_files(
                        owner=gh_owner,
                        repo=gh_name,
                        branch=active_branch,
                        target_paths=target_paths,
                        token=token,
                        max_file_bytes=settings.max_file_size_bytes,
                        max_archive_bytes=max(settings.max_repo_size_bytes * 2, 80_000_000),
                    )
                    for entry in work_items:
                        content = archive_map.get(entry["path"])
                        if content is not None:
                            fetched_files.append((entry, content))
                        else:
                            fetch_failures += 1
                    await _update_status(
                        repo_id=repo_id,
                        job_id=job_id,
                        status="fetching",
                        progress_percent=45,
                        stage=f"Loaded {len(fetched_files)}/{len(work_items)} source files from archive.",
                    )
                except Exception as archive_exc:
                    if getattr(archive_exc, "status_code", None) in (401, 403, 429):
                        raise
                    logger.warning("Archive fetch failed (%s); falling back to blob API.", archive_exc)
                    fetched_files.clear()
                    fetch_failures = 0

            if not fetched_files and len(work_items) > 0:
                async with httpx.AsyncClient(timeout=25.0) as client:
                    batch_size = max(1, settings.indexing_concurrency * 2)
                    for i in range(0, len(work_items), batch_size):
                        batch = work_items[i:i + batch_size]
                        await asyncio.gather(*[_fetch_one(client, e) for e in batch])
                        pct = 18 + int(27 * ((i + len(batch)) / len(work_items)))
                        await _update_status(
                            repo_id=repo_id,
                            job_id=job_id,
                            status="fetching",
                            progress_percent=min(45, pct),
                            stage=f"Fetched {min(i + len(batch), len(work_items))}/{len(work_items)} source files...",
                        )

        # Parse with Tree-sitter and create semantic chunks
        await _update_status(
            repo_id=repo_id,
            job_id=job_id,
            status="parsing",
            progress_percent=50,
            stage=f"Parsing {len(fetched_files)} files with Tree-sitter & chunking semantically...",
        )

        all_chunks: list[CodeChunk] = []
        for idx, (entry, content) in enumerate(fetched_files):
            path = entry["path"]
            raw_lang = detect_language(path)
            parsed = parser_service.parse_file(path, content, language=raw_lang)
            chunks = chunk_parsed_file(
                repo_id=repo_id,
                owner_id=owner_id,
                parsed=parsed,
                content=content,
            )
            all_chunks.extend(chunks)

            symbol_docs = [
                {
                    "name": s.name,
                    "kind": s.kind,
                    "signature": s.signature,
                    "start_line": s.start_line,
                    "end_line": s.end_line,
                    "parent": s.parent,
                }
                for s in parsed.symbols
            ]
            await db.repo_files.update_one(
                {"repo_id": repo_id, "path": path},
                {
                    "$set": {
                        "repo_id": repo_id,
                        "owner_id": owner_id,
                        "path": path,
                        "sha": entry.get("sha", ""),
                        "size_bytes": int(entry.get("size", len(content.encode("utf-8", errors="ignore")))),
                        "language": parsed.language,
                        "line_count": parsed.line_count,
                        "indexing_status": "indexed",
                        "skip_reason": None,
                        "chunk_count": len(chunks),
                        "symbol_count": len(symbol_docs),
                        "imports_count": len(parsed.imports),
                        "symbols": symbol_docs,
                        "imports": parsed.imports,
                        "content": content,
                        "updated_at": datetime.now(timezone.utc),
                    }
                },
                upsert=True,
            )
            if (idx + 1) % 20 == 0 or (idx + 1) == len(fetched_files):
                pct = 50 + int(15 * ((idx + 1) / max(1, len(fetched_files))))
                await _update_status(
                    repo_id=repo_id,
                    job_id=job_id,
                    status="parsing",
                    progress_percent=min(65, pct),
                    stage=f"Parsed {idx + 1}/{len(fetched_files)} files ({len(all_chunks)} semantic chunks)...",
                    extra_job_fields={
                        "files_processed": idx + 1,
                        "chunks_created": len(all_chunks),
                    },
                )

        # Generate real Sentence Transformers embeddings & upsert to Qdrant
        embeddings_stored = 0
        if all_chunks:
            await _update_status(
                repo_id=repo_id,
                job_id=job_id,
                status="embedding",
                progress_percent=70,
                stage=f"Generating embeddings for {len(all_chunks)} chunks with {settings.embedding_model}...",
                extra_job_fields={"chunks_created": len(all_chunks)},
            )

            texts = [c.embedding_text for c in all_chunks]
            vectors: list[list[float]] = []
            embed_batch = max(16, settings.embedding_batch_size)
            for i in range(0, len(texts), embed_batch):
                batch_texts = texts[i:i + embed_batch]
                batch_vecs = await embedding_service.embed_texts(batch_texts)
                vectors.extend(batch_vecs)
                pct = 70 + int(15 * ((i + len(batch_texts)) / len(texts)))
                await _update_status(
                    repo_id=repo_id,
                    job_id=job_id,
                    status="embedding",
                    progress_percent=min(85, pct),
                    stage=f"Embedded {min(i + len(batch_texts), len(texts))}/{len(texts)} code chunks...",
                )

            await _update_status(
                repo_id=repo_id,
                job_id=job_id,
                status="storing",
                progress_percent=88,
                stage=f"Storing {len(vectors)} vectors in {vector_store_service.provider} with repository isolation...",
            )

            embeddings_stored = await vector_store_service.upsert_chunks(chunks=all_chunks, vectors=vectors)

            # Persist chunks in MongoDB (used for BM25 lexical search and inspection)
            chunk_docs = [
                {
                    "chunk_id": c.chunk_id,
                    "repo_id": c.repo_id,
                    "owner_id": c.owner_id,
                    "file_path": c.file_path,
                    "language": c.language,
                    "symbol_name": c.symbol_name,
                    "symbol_kind": c.symbol_kind,
                    "signature": c.signature,
                    "parent_symbol": c.parent_symbol,
                    "start_line": c.start_line,
                    "end_line": c.end_line,
                    "code": c.code,
                    "content_hash": c.content_hash,
                    "metadata": c.metadata,
                    "created_at": datetime.now(timezone.utc),
                }
                for c in all_chunks
            ]
            for start in range(0, len(chunk_docs), 200):
                batch = chunk_docs[start:start + 200]
                for doc in batch:
                    await db.code_chunks.update_one(
                        {"repo_id": repo_id, "chunk_id": doc["chunk_id"]},
                        {"$set": doc},
                        upsert=True,
                    )

        # Build dependency graph
        await _update_status(
            repo_id=repo_id,
            job_id=job_id,
            status="storing",
            progress_percent=95,
            stage="Building repository dependency graph and updating statistics...",
            extra_job_fields={"embeddings_stored": embeddings_stored},
        )
        await rebuild_and_store_graph(repo_id)

        # Compute real aggregate repository statistics from MongoDB
        indexed_files = await db.repo_files.find(
            {"repo_id": repo_id, "indexing_status": "indexed"},
            {"language": 1, "line_count": 1, "symbol_count": 1, "size_bytes": 1, "_id": 0},
        ).to_list(length=5000)

        lang_counts = Counter(f.get("language", "text") for f in indexed_files)
        total_chunks_db = await db.code_chunks.count_documents({"repo_id": repo_id})
        skipped_db = await db.repo_files.count_documents({"repo_id": repo_id, "indexing_status": "skipped"})
        total_vectors = total_chunks_db
        try:
            total_vectors = await vector_store_service.count_repo_vectors(
                repo_id=repo_id, owner_id=owner_id
            )
        except Exception:
            pass

        stats = {
            "total_files": len(indexed_files) + skipped_db,
            "indexed_files": len(indexed_files),
            "skipped_files": skipped_db + fetch_failures,
            "total_chunks": total_chunks_db,
            "total_embeddings": total_vectors,
            "total_lines": sum(int(f.get("line_count", 0)) for f in indexed_files),
            "total_symbols": sum(int(f.get("symbol_count", 0)) for f in indexed_files),
            "size_bytes": sum(int(f.get("size_bytes", 0)) for f in indexed_files),
            "languages": dict(lang_counts.most_common()),
        }

        finished_at = datetime.now(timezone.utc)
        duration = round((finished_at - started_at).total_seconds(), 2)

        await db.repositories.update_one(
            {"_id": ObjectId(repo_id)},
            {
                "$set": {
                    "selected_branch": active_branch,
                    "stats": stats,
                    "last_indexed_at": finished_at,
                    "updated_at": finished_at,
                }
            },
        )
        await _update_status(
            repo_id=repo_id,
            job_id=job_id,
            status="completed",
            progress_percent=100,
            stage=(
                f"Indexing complete: {len(indexed_files)} files, {total_chunks_db} chunks, "
                f"{total_vectors} embeddings ({duration}s)."
            ),
            extra_job_fields={
                "files_processed": len(fetched_files),
                "chunks_created": len(all_chunks),
                "embeddings_stored": embeddings_stored,
                "finished_at": finished_at,
                "duration_seconds": duration,
            },
        )
        logger.info("Repository %s indexed successfully (%s) in %.2fs.", repo_id, mode, duration)

    except Exception as exc:
        finished_at = datetime.now(timezone.utc)
        duration = round((finished_at - started_at).total_seconds(), 2)
        err_msg = getattr(exc, "message", None) or str(exc)
        logger.exception("Repository %s indexing failed: %s", repo_id, err_msg)
        await _update_status(
            repo_id=repo_id,
            job_id=job_id,
            status="failed",
            progress_percent=100,
            stage="Indexing failed",
            error_message=err_msg,
            extra_job_fields={
                "finished_at": finished_at,
                "duration_seconds": duration,
            },
        )
