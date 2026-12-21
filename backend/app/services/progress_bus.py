"""In-process async pub/sub event bus for real-time repository indexing SSE streams."""

from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any


class ProgressBus:
    """Broadcasts indexing progress snapshots to active SSE subscribers per repository."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._latest: dict[str, dict[str, Any]] = {}

    def subscribe(self, repo_id: str) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=100)
        self._subscribers[repo_id].add(queue)
        if repo_id in self._latest:
            queue.put_nowait(self._latest[repo_id])
        return queue

    def unsubscribe(self, repo_id: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subscribers.get(repo_id)
        if subs:
            subs.discard(queue)
            if not subs:
                self._subscribers.pop(repo_id, None)

    async def publish(self, repo_id: str, payload: dict[str, Any]) -> None:
        self._latest[repo_id] = payload
        subs = list(self._subscribers.get(repo_id, set()))
        for queue in subs:
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(payload)
            except asyncio.QueueFull:
                pass


progress_bus = ProgressBus()
