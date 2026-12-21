# RepoPilot AI

**Navigate Code. Understand Everything.**

RepoPilot AI is a production-oriented intelligent repository analysis and codebase understanding platform powered by Retrieval-Augmented Generation (RAG), Tree-sitter AST code parsing, Sentence Transformers embeddings, Qdrant vector search, hybrid dense + BM25 retrieval with optional CrossEncoder reranking, MongoDB persistence, and Groq LLM inference.

---

## Architecture Overview

```
React + Vite + TypeScript + Tailwind UI
                 │
                 ▼
          FastAPI Backend
   ┌─────────────┴──────────────┐
   │                            │
   ▼                            ▼
Ingestion Pipeline         RAG Query Pipeline
1. GitHub REST / OAuth     1. Intent + Query Rewrite
2. SHA Incremental Diff    2. Qdrant Dense + BM25 Lexical
3. Tree-sitter (9 langs)   3. Reciprocal Rank Fusion (RRF)
4. Semantic AST Chunking   4. Optional CrossEncoder Rerank
5. Sentence Transformers   5. Prompt-Injection-Safe Context
6. Qdrant Vector Upsert    6. Groq LLM (SSE Streaming)
7. Dependency Graph        7. Clickable file:line Citations
   │                            │
   └─────────────┬──────────────┘
                 ▼
        MongoDB + Qdrant
```

---

## Key Capabilities

- **Code-Aware RAG (Tree-sitter)**: Parses Python, Java, JavaScript, TypeScript/TSX, C, C++, HTML, CSS, and Go into functions, classes, methods, structs, interfaces, and imports with exact 1-based line ranges.
- **Semantic Code Chunking**: Preserves AST symbol boundaries, emits separate import headers, splits oversized symbols with line overlap, and covers gap lines so nothing is silently dropped.
- **Hybrid Retrieval + Reranking**: Combines Qdrant cosine vector search with identifier-aware BM25 (`snake_case` + `camelCase` splitting) via Reciprocal Rank Fusion (RRF) and optional `CrossEncoder` reranking.
- **Source-Level Citations**: Every technical answer cites file paths and line ranges that open directly inside the syntax-highlighted Code Explorer.
- **Incremental Indexing & Live SSE**: Diffs Git blob SHAs to re-embed only modified or added files and streams progress updates over Server-Sent Events.
- **Repository Intelligence**: Dependency graph visualization, cached AI summaries (repo / file / symbol), side-by-side repository comparison, and a configurable RAG Evaluation Runner (Hit@K, MRR, Context Precision, Context Recall, Latency, optional Groq Faithfulness Judge).
- **Security & Isolation**: JWT auth, bcrypt password hashing, RBAC (`user`/`admin`), Fernet-encrypted GitHub OAuth tokens (never returned to the frontend), HTTPS/SSRF validation, path traversal checks, prompt-injection delimiters, sliding-window rate limiting, and per-owner Qdrant filtering.
- **Zero Fake Data**: Missing environment variables (MongoDB, Qdrant, Groq, JWT, GitHub OAuth) return explicit HTTP `503` configuration errors rather than mocked responses.

---

## Backend Service Modules

| Service | Responsibility |
| --- | --- |
| `auth_service.py` | Registration, login, bcrypt, JWT, profile, password change |
| `github_service.py` | GitHub REST API, OAuth exchange, encrypted token storage |
| `repository_service.py` | Repo CRUD, RBAC isolation, file tree builder, safe deletion |
| `ingestion_service.py` | Background pipeline, exclusion filters, incremental SHA diff |
| `parser_service.py` | Tree-sitter AST parsing for 9 programming languages |
| `chunking_service.py` | Syntax-aware semantic chunking with exact line metadata |
| `embedding_service.py` | Lazy-loaded configurable Sentence Transformers encoder |
| `qdrant_service.py` | Collection setup, deduplicated upserts, isolated search/delete |
| `retrieval_service.py` | Intent classification, BM25, Qdrant dense, RRF hybrid fusion |
| `reranking_service.py` | Optional CrossEncoder reranking stage |
| `rag_service.py` | Query rewrite, context builder, grounded Groq generation/SSE |
| `llm_service.py` | Async Groq API client (standard + streaming) |
| `chat_service.py` | Repository-scoped chat sessions & history persistence |
| `analytics_service.py` | Real MongoDB-aggregated metrics & latency telemetry |
| `graph_service.py` | Import-resolution dependency graph builder |
| `summary_service.py` | Cached AI summaries for repos, files, and symbols |
| `comparison_service.py` | Structural diff + Groq comparison between two repos |
| `evaluation_service.py` | Retrieval metrics & optional LLM faithfulness evaluation |
| `progress_bus.py` | Async SSE pub/sub event bus for indexing progress |

---

## Local Setup

### Prerequisites
- Python 3.12+
- Node.js 20+
- MongoDB (local Docker or MongoDB Atlas)
- Qdrant (local Docker, Qdrant Cloud, or embedded local disk via `QDRANT_LOCAL_PATH`)
- Groq API key

### 1. Environment Variables
```bash
cp .env.example .env
```
Fill in at least:
- `JWT_SECRET` (generate with `python -c "import secrets; print(secrets.token_urlsafe(48))"`)
- `MONGODB_URI`
- `QDRANT_URL` (and `QDRANT_API_KEY` for Qdrant Cloud) **or** `QDRANT_LOCAL_PATH=./data/qdrant`
- `GROQ_API_KEY`
- Optional: `GITHUB_CLIENT_ID` & `GITHUB_CLIENT_SECRET` for private repo OAuth

### 2. Start Databases via Docker Compose (optional)
```bash
docker compose up -d mongodb qdrant
```

### 3. Run Backend
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
# Optional Ragas evaluation extras:
# pip install -r requirements-eval.txt
uvicorn app.main:app --reload --port 8000
```
API docs are available at `http://localhost:8000/docs`.

### 4. Run Frontend
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```
Open `http://localhost:5173`.

---

## Running Automated Tests
```bash
backend\.venv\Scripts\python.exe -m pytest -c backend\pytest.ini backend\tests\test_pipeline.py -v
```
Tests verify security utilities, SSRF guards, prompt sanitization, Tree-sitter parsing across all 9 languages, semantic chunking, embedded Qdrant vector storage/isolation/deletion, RRF hybrid fusion, dependency graph resolution, and honest HTTP 401/503 API contracts.

---

## Key API Endpoints

- `GET /api/health` — Live readiness status for MongoDB, Qdrant, Groq, Embeddings, GitHub OAuth, JWT
- `POST /api/auth/register` | `POST /api/auth/login` | `GET /api/auth/me` | `PATCH /api/auth/me` | `POST /api/auth/change-password`
- `GET /api/github/status` | `GET /api/github/oauth/start` | `GET /api/github/oauth/callback` | `DELETE /api/github/oauth/disconnect` | `GET /api/github/repos`
- `GET /api/repositories` | `POST /api/repositories` | `GET /api/repositories/{id}` | `DELETE /api/repositories/{id}`
- `POST /api/repositories/{id}/reindex` | `GET /api/repositories/{id}/jobs` | `GET /api/repositories/{id}/progress/stream` (SSE)
- `GET /api/repositories/{id}/tree` | `GET /api/repositories/{id}/files` | `GET /api/repositories/{id}/file?path=...`
- `GET /api/repositories/{id}/graph` | `POST /api/repositories/{id}/search` | `POST /api/repositories/{id}/summarize`
- `POST /api/repositories/compare` | `POST /api/repositories/{id}/evaluate` | `GET /api/repositories/{id}/evaluations`
- `GET /api/chat/suggested-questions` | `GET/POST /api/chat/sessions` | `GET/POST/DELETE /api/chat/sessions/{id}/messages` | `POST /api/chat/sessions/{id}/messages/stream` (SSE)
- `GET /api/analytics/overview`

---

## Cloud Deployment

### Option 1: Single-Service Render Free Tier (\$0 / No Credit Card)
The root [Dockerfile](Dockerfile) and [render.yaml](render.yaml) deploy **both** the React frontend and FastAPI backend inside **one single Render Free Web Service** (fits comfortably in 512 MB RAM, no CORS headaches, same-origin `/api`):
- Builds `frontend/` with `VITE_API_URL=/api` into `/app/static`
- Installs `backend/requirements-render.txt` (excludes PyTorch / `sentence-transformers` / `transformers` / `scipy`)
- Uses `EMBEDDING_PROVIDER=api` (default: Jina AI `https://api.jina.ai/v1/embeddings` with `jina-embeddings-v3`, or Hugging Face Router `https://router.huggingface.co/v1/embeddings`)
- Uses `VECTOR_STORE_PROVIDER=atlas` (stores vectors persistently in your existing free MongoDB Atlas M0 `vector_chunks` collection — no Qdrant Cloud card or ephemeral local disk required)
- Sets `ENABLE_RERANKING=false` (keeps hybrid dense + BM25 RRF retrieval fast in low RAM)

**Steps:**
1. Push your repo to GitHub.
2. Go to https://dashboard.render.com → **New** → **Web Service** (or **New → Blueprint**) → select `Devanshuthakur124/Repopilot-Ai`, Runtime: **Docker**, Plan: **Free**.
3. Fill in the env vars: `MONGODB_URI`, `GROQ_API_KEY`, `EMBEDDING_API_KEY` (free key from https://jina.ai/embeddings/), `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and (once Render assigns your single URL `https://<your-app>.onrender.com`):
   - `FRONTEND_URL=https://<your-app>.onrender.com`
   - `CORS_ORIGINS=https://<your-app>.onrender.com`
   - `GITHUB_OAUTH_REDIRECT_URI=https://<your-app>.onrender.com/api/github/oauth/callback`
4. Update your GitHub OAuth App's **Authorization callback URL** to `https://<your-app>.onrender.com/api/github/oauth/callback`.

*(Optional Atlas Vector Search index: RepoPilot automatically falls back to exact NumPy cosine similarity over stored MongoDB vectors if no search index exists. To enable native HNSW `$vectorSearch` in Atlas UI → **Search & Vector Search** → create index `repopilot_vector_index` on `repopilot.vector_chunks` with `embedding` (`numDimensions`: match your model, e.g. `1024` for `jina-embeddings-v3`, `similarity`: `"cosine"`) and filter fields `repo_id`, `owner_id`, `language`, `file_path`.)*

### Option 2: Render Standard (2 GB) / Full-Stack Docker
- **Backend**: `backend/Dockerfile` or `requirements.txt` with `EMBEDDING_PROVIDER=local` and `VECTOR_STORE_PROVIDER=qdrant` connected to **MongoDB Atlas** and **Qdrant Cloud**.
- **Frontend**: Vercel (`frontend/vercel.json`) or Render Static Site with `VITE_API_URL=https://<your-backend-domain>/api`.
- **Full-stack Docker**: Run `docker compose up --build` after configuring `.env`.
