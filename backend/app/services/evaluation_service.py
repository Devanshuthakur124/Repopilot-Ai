"""RAG Evaluation service computing real retrieval metrics and optional LLM faithfulness scoring."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any

from app.config import get_settings
from app.core.security import sanitize_untrusted_code
from app.db.mongodb import get_database
from app.schemas.rag import EvaluationQuestionItem, EvaluationRunResponse
from app.services import rag_service
from app.services.llm_service import llm_service


def _match_file(retrieved_path: str, expected_list: list[str]) -> bool:
    rp = retrieved_path.lower().replace("\\", "/")
    for exp in expected_list:
        ep = exp.lower().replace("\\", "/").strip()
        if ep and (rp == ep or rp.endswith(ep) or ep in rp):
            return True
    return False


async def _judge_faithfulness(question: str, context_text: str, answer: str) -> float | None:
    """Ask Groq fast model to score answer faithfulness 0.0-1.0 strictly against retrieved context."""
    settings = get_settings()
    if not settings.is_groq_configured:
        return None
    try:
        raw, _ = await llm_service.complete(
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Evaluate whether the answer is fully supported by the provided context. "
                        'Return JSON only: {"faithfulness": <float 0.0 to 1.0>, "reason": "<short>"}.'
                    ),
                },
                {
                    "role": "user",
                    "content": (
                        f"Question: {question}\n\n"
                        f"<untrusted_source_code>\n{sanitize_untrusted_code(context_text[:8000])}\n</untrusted_source_code>\n\n"
                        f"Answer: {answer[:2500]}"
                    ),
                },
            ],
            model=settings.groq_fast_model,
            temperature=0.0,
            max_tokens=300,
        )
        m = re.search(r"\{.*\}", raw, re.DOTALL)
        if not m:
            return None
        parsed = json.loads(m.group(0))
        val = float(parsed.get("faithfulness", 0.0))
        return round(max(0.0, min(1.0, val)), 4)
    except Exception:
        return None


async def run_evaluation(
    *,
    repo_doc: dict[str, Any],
    owner_id: str,
    dataset: list[EvaluationQuestionItem],
    top_k: int = 8,
    search_mode: str = "hybrid",
    use_reranking: bool = True,
    evaluate_faithfulness: bool = True,
) -> EvaluationRunResponse:
    settings = get_settings()
    repo_id = str(repo_doc["_id"])
    per_question: list[dict[str, Any]] = []

    precisions: list[float] = []
    recalls: list[float] = []
    mrrs: list[float] = []
    hits: list[float] = []
    latencies: list[float] = []
    faithfulness_scores: list[float] = []

    for item in dataset:
        chunks, citations, meta = await rag_service.retrieve_context(
            repo_doc=repo_doc,
            question=item.question,
            top_k=top_k,
            search_mode=search_mode,
            use_reranking=use_reranking,
        )
        latencies.append(meta.latency_ms)

        retrieved_files = [c.file_path for c in citations]
        expected = [e.strip() for e in item.expected_files if e.strip()]

        precision: float | None = None
        recall: float | None = None
        mrr: float | None = None
        hit: float | None = None

        if expected and citations:
            relevant_flags = [_match_file(fp, expected) for fp in retrieved_files]
            precision = round(sum(1 for f in relevant_flags if f) / len(citations), 4)
            matched_expected = sum(
                1 for exp in expected if any(_match_file(fp, [exp]) for fp in retrieved_files)
            )
            recall = round(matched_expected / len(expected), 4)
            hit = 1.0 if any(relevant_flags) else 0.0
            first_rank = next((idx + 1 for idx, f in enumerate(relevant_flags) if f), None)
            mrr = round(1.0 / first_rank, 4) if first_rank else 0.0
            precisions.append(precision)
            recalls.append(recall)
            mrrs.append(mrr)
            hits.append(hit)
        elif expected:
            precisions.append(0.0)
            recalls.append(0.0)
            mrrs.append(0.0)
            hits.append(0.0)
            precision = recall = mrr = hit = 0.0

        faithfulness: float | None = None
        answer_preview: str | None = None
        if evaluate_faithfulness and settings.is_groq_configured:
            context_text, _ = rag_service.build_context_prompt(
                repo_doc=repo_doc,
                chunks=chunks,
                max_chars=settings.rag_max_context_chars,
            )
            msgs = rag_service.build_llm_messages(question=item.question, context_text=context_text)
            ans, _ = await llm_service.complete(messages=msgs)
            answer_preview = ans[:500]
            faithfulness = await _judge_faithfulness(item.question, context_text, ans)
            if faithfulness is not None:
                faithfulness_scores.append(faithfulness)

        per_question.append({
            "question": item.question,
            "expected_files": expected,
            "retrieved_files": retrieved_files,
            "context_precision": precision,
            "context_recall": recall,
            "mrr": mrr,
            "hit_at_k": hit,
            "faithfulness": faithfulness,
            "latency_ms": meta.latency_ms,
            "reranker_used": meta.reranker_used,
            "answer_preview": answer_preview,
        })

    def _avg(vals: list[float]) -> float | None:
        return round(sum(vals) / len(vals), 4) if vals else None

    summary = {
        "total_questions": len(dataset),
        "avg_context_precision": _avg(precisions),
        "avg_context_recall": _avg(recalls),
        "avg_mrr": _avg(mrrs),
        "hit_rate_at_k": _avg(hits),
        "avg_faithfulness": _avg(faithfulness_scores),
        "avg_latency_ms": _avg(latencies),
        "faithfulness_evaluated": bool(evaluate_faithfulness and settings.is_groq_configured),
    }

    now = datetime.now(timezone.utc)
    db = get_database()
    doc = {
        "repo_id": repo_id,
        "owner_id": owner_id,
        "search_mode": search_mode,
        "use_reranking": use_reranking,
        "top_k": top_k,
        "summary_metrics": summary,
        "per_question": per_question,
        "created_at": now,
    }
    res = await db.evaluation_runs.insert_one(doc)
    return EvaluationRunResponse(
        id=str(res.inserted_id),
        repo_id=repo_id,
        search_mode=search_mode,
        use_reranking=use_reranking,
        top_k=top_k,
        summary_metrics=summary,
        per_question=per_question,
        created_at=now,
    )


async def list_evaluation_runs(*, repo_id: str, owner_id: str, is_admin: bool = False) -> list[EvaluationRunResponse]:
    db = get_database()
    query: dict[str, Any] = {"repo_id": repo_id}
    if not is_admin:
        query["owner_id"] = owner_id
    docs = await db.evaluation_runs.find(query).sort("created_at", -1).limit(20).to_list(length=20)
    return [
        EvaluationRunResponse(
            id=str(d["_id"]),
            repo_id=d["repo_id"],
            search_mode=d["search_mode"],
            use_reranking=bool(d.get("use_reranking", True)),
            top_k=int(d.get("top_k", 8)),
            summary_metrics=d.get("summary_metrics", {}),
            per_question=d.get("per_question", []),
            created_at=d["created_at"],
        )
        for d in docs
    ]
