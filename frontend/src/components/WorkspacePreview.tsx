import React, { useState } from 'react';
import { Highlight, themes } from 'prism-react-renderer';
import { FileCode2, MessageSquareCode, ChevronRight } from 'lucide-react';

interface PreviewCitation {
  id: string;
  file: string;
  language: string;
  startLine: number;
  endLine: number;
  symbol: string;
  code: string;
}

interface PreviewScenario {
  id: string;
  num: string;
  prompt: string;
  intent: string;
  answer: string[];
  telemetry: string;
  citations: PreviewCitation[];
}

const SCENARIOS: PreviewScenario[] = [
  {
    id: 'auth',
    num: '01',
    prompt: 'How does JWT authentication work?',
    intent: 'authentication_security',
    answer: [
      'Passwords are hashed and verified with bcrypt (`hash_password` / `verify_password`). On login or GitHub OAuth sign-in, `create_access_token` signs an HS256 JWT containing the user ID, email, role, and expiry.',
      'Protected endpoints depend on `get_current_user`, which verifies the Bearer token and enforces owner-level isolation across MongoDB and vector queries.',
    ],
    telemetry: 'auth: hs256 · bcrypt · owner-isolated',
    citations: [
      {
        id: 'sec',
        file: 'backend/app/core/security.py',
        language: 'python',
        startLine: 58,
        endLine: 77,
        symbol: 'function create_access_token',
        code: `def create_access_token(
    *,
    subject: str,
    email: str,
    role: str,
    expires_minutes: int | None = None,
) -> str:
    settings = get_settings()
    secret = _require_jwt_secret()
    now = datetime.now(timezone.utc)
    exp_delta = timedelta(minutes=expires_minutes or settings.jwt_expire_minutes)
    payload = {
        "sub": subject,
        "email": email,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + exp_delta).timestamp()),
        "type": "access",
    }
    return jwt.encode(payload, secret, algorithm=settings.jwt_algorithm)`,
      },
      {
        id: 'verify',
        file: 'backend/app/core/security.py',
        language: 'python',
        startLine: 39,
        endLine: 47,
        symbol: 'function verify_password',
        code: `def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except ValueError:
        return False`,
      },
    ],
  },
  {
    id: 'hybrid',
    num: '02',
    prompt: 'How does hybrid retrieval fuse results?',
    intent: 'code_explanation',
    answer: [
      'RepoPilot AI runs two searches in parallel: semantic cosine search over dense embeddings and identifier-aware BM25 keyword search (splitting `camelCase` and `snake_case` tokens).',
      'Both ranked lists are merged with Reciprocal Rank Fusion (`1 / (rrf_k + rank)`), boosting chunks found by both methods so exact function names and conceptual queries both surface cleanly.',
    ],
    telemetry: 'mode: hybrid · dense + bm25 · rrf_k=60',
    citations: [
      {
        id: 'rrf',
        file: 'backend/app/services/retrieval_service.py',
        language: 'python',
        startLine: 136,
        endLine: 159,
        symbol: 'function reciprocal_rank_fusion',
        code: `def reciprocal_rank_fusion(
    dense_results: list[dict[str, Any]],
    lexical_results: list[dict[str, Any]],
    *,
    rrf_k: int = 60,
) -> list[dict[str, Any]]:
    merged, rrf_scores, sources = {}, {}, {}

    for rank, item in enumerate(dense_results, start=1):
        cid = item["chunk_id"]
        merged[cid] = dict(item)
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + 1.0 / (rrf_k + rank)
        sources.setdefault(cid, set()).add("dense")

    for rank, item in enumerate(lexical_results, start=1):
        cid = item["chunk_id"]
        merged.setdefault(cid, dict(item))
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + 1.0 / (rrf_k + rank)
        sources.setdefault(cid, set()).add("lexical")

    return sorted(
        ({**merged[c], "score": s} for c, s in rrf_scores.items()),
        key=lambda x: x["score"],
        reverse=True,
    )`,
      },
      {
        id: 'tok',
        file: 'backend/app/services/retrieval_service.py',
        language: 'python',
        startLine: 27,
        endLine: 41,
        symbol: 'function tokenize_code',
        code: `def tokenize_code(text: str) -> list[str]:
    """Tokenize identifiers handling snake_case & camelCase."""
    tokens: list[str] = []
    for raw in _TOKEN_RE.findall(text):
        lower = raw.lower()
        if len(lower) >= 2:
            tokens.append(lower)
        camel_parts = _CAMEL_SPLIT_RE.split(raw)
        if len(camel_parts) > 1:
            tokens.extend(p.lower() for p in camel_parts if len(p) >= 2)
        if "_" in raw:
            tokens.extend(p.lower() for p in raw.split("_") if len(p) >= 2)
    return tokens`,
      },
    ],
  },
  {
    id: 'graph',
    num: '03',
    prompt: 'How are module dependencies mapped?',
    intent: 'architecture_overview',
    answer: [
      'During indexing, Tree-sitter extracts import statements across Python, TypeScript, JavaScript, Java, Go, C, and C++ files without executing any repository code.',
      '`build_dependency_graph` resolves internal relative and dotted module paths, builds directed `source → target` edges, and calculates `in_degree` / `out_degree` hub metrics for the Explorer graph.',
    ],
    telemetry: 'ast: tree-sitter · static analysis only',
    citations: [
      {
        id: 'dep',
        file: 'backend/app/services/graph_service.py',
        language: 'python',
        startLine: 125,
        endLine: 141,
        symbol: 'function build_dependency_graph',
        code: `def build_dependency_graph(repo_id: str, files: list[dict[str, Any]]) -> dict[str, Any]:
    path_set = {f["path"] for f in files}
    in_deg, out_deg = defaultdict(int), defaultdict(int)
    edge_keys, edges = set(), []

    for f in files:
        src = f["path"]
        lang = f.get("language", "text")
        for target in _extract_raw_targets(lang, f.get("imports", [])):
            resolved = _resolve_target(src, lang, target, path_set)
            if resolved and resolved != src and (src, resolved) not in edge_keys:
                edge_keys.add((src, resolved))
                edges.append({"source": src, "target": resolved, "import_text": target})
                out_deg[src] += 1
                in_deg[resolved] += 1

    return {"repo_id": repo_id, "nodes": len(files), "edges": edges}`,
      },
    ],
  },
];

export const WorkspacePreview: React.FC = () => {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [citationIdx, setCitationIdx] = useState(0);
  const [mobilePane, setMobilePane] = useState<'chat' | 'code'>('chat');

  const scenario = SCENARIOS[scenarioIdx];
  const activeCitation = scenario.citations[citationIdx] || scenario.citations[0];
  const citationEndLine = activeCitation.startLine + activeCitation.code.split('\n').length - 1;

  const handleSelectScenario = (idx: number) => {
    setScenarioIdx(idx);
    setCitationIdx(0);
  };

  const handleSelectCitation = (idx: number) => {
    setCitationIdx(idx);
    setMobilePane('code');
  };

  return (
    <div className="space-y-4">
      {/* Top Scenario Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {SCENARIOS.map((sc, idx) => (
            <button
              key={sc.id}
              onClick={() => handleSelectScenario(idx)}
              className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                scenarioIdx === idx
                  ? 'border-[#171717] bg-[#171717] text-white'
                  : 'border-[#E4E4DF] bg-white text-[#52524E] hover:border-[#171717]/40 hover:text-[#171717]'
              }`}
            >
              <span className={`font-mono text-[10px] ${scenarioIdx === idx ? 'text-[#C8F169]' : 'text-[#A3A39C]'}`}>
                {sc.num}
              </span>
              <span className="truncate max-w-[200px]">{sc.prompt}</span>
            </button>
          ))}
        </div>
        <span className="hidden md:inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#787872]">
          <span className="lime-dot" />
          Interactive Preview · Click a citation
        </span>
      </div>

      {/* Unified IDE Preview Frame */}
      <div className="mono-panel overflow-hidden">
        {/* Window Chrome */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4DF] bg-[#F8F8F6] px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#D6D6D0]" />
              <span className="h-2 w-2 rounded-full bg-[#D6D6D0]" />
              <span className="h-2 w-2 rounded-full bg-[#C8F169]" />
            </span>
            <span className="truncate font-mono text-[11px] text-[#52524E]">
              Devanshuthakur124/Repopilot-Ai
            </span>
          </div>

          {/* Mobile Pane Switcher */}
          <div className="inline-flex rounded border border-[#E4E4DF] bg-white p-0.5 lg:hidden">
            <button
              onClick={() => setMobilePane('chat')}
              className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                mobilePane === 'chat' ? 'bg-[#171717] text-white' : 'text-[#666662]'
              }`}
            >
              AI Answer
            </button>
            <button
              onClick={() => setMobilePane('code')}
              className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                mobilePane === 'code' ? 'bg-[#171717] text-white' : 'text-[#666662]'
              }`}
            >
              Code View
            </button>
          </div>
        </div>

        {/* Split Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[380px]">
          {/* Left: AI Assistant */}
          <div
            className={`lg:col-span-5 flex-col justify-between p-5 border-b lg:border-b-0 lg:border-r border-[#E4E4DF] bg-white space-y-5 ${
              mobilePane === 'chat' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-[#787872]">
                <MessageSquareCode className="h-3.5 w-3.5 stroke-[1.5] text-[#171717]" />
                AI Assistant
              </div>

              <div className="ml-auto max-w-[92%] rounded-md bg-[#171717] px-3.5 py-2 text-xs text-white">
                {scenario.prompt}
              </div>

              <div className="border-l-2 border-[#C8F169] pl-4 space-y-2.5 text-xs leading-relaxed text-[#262624]">
                {scenario.answer.map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
              </div>

              <div className="space-y-1.5 pt-1">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#787872]">
                  References ({scenario.citations.length})
                </p>
                {scenario.citations.map((cit, idx) => {
                  const active = idx === citationIdx;
                  return (
                    <button
                      key={cit.id}
                      onClick={() => handleSelectCitation(idx)}
                      className={`w-full flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#171717] bg-[#F2FAD8]/60 text-[#171717]'
                          : 'border-[#E4E4DF] bg-[#F8F8F6] text-[#52524E] hover:border-[#171717]/40'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
                        <span className="truncate font-mono text-[11px] font-medium">{cit.file}</span>
                      </span>
                      <span className="shrink-0 inline-flex items-center gap-1 font-mono text-[10px] text-[#52524E]">
                        L{cit.startLine}–{cit.startLine + cit.code.split('\n').length - 1}
                        <ChevronRight className="h-3 w-3" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[#E4E4DF] pt-3 font-mono text-[10px] text-[#787872] flex flex-wrap justify-between gap-2">
              <span>intent: {scenario.intent}</span>
              <span>{scenario.telemetry}</span>
            </div>
          </div>

          {/* Right: Syntax-Highlighted Code Explorer */}
          <div
            className={`lg:col-span-7 flex-col bg-white overflow-hidden ${
              mobilePane === 'code' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4DF] px-4 py-2.5 bg-[#F8F8F6]/70">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs font-medium text-[#171717]">
                  {activeCitation.file}
                </p>
                <p className="font-mono text-[10px] text-[#787872]">
                  {activeCitation.symbol} · highlighted L{activeCitation.startLine}–L{citationEndLine}
                </p>
              </div>
              <span className="badge font-mono border-[#C8F169] bg-[#F2FAD8] text-[#2F3F07]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#6E9416]" />
                {activeCitation.language}
              </span>
            </div>

            <div className="flex-1 overflow-auto px-4 py-4 font-mono text-[11.5px] leading-[1.65] bg-white">
              <Highlight
                theme={themes.github}
                code={activeCitation.code}
                language={activeCitation.language}
              >
                {({ style, tokens, getLineProps, getTokenProps }) => (
                  <pre style={{ ...style, background: 'transparent', margin: 0 }}>
                    {tokens.map((line, i) => {
                      const lineNo = activeCitation.startLine + i;
                      const isCited = lineNo >= activeCitation.startLine && lineNo <= activeCitation.endLine;
                      return (
                        <div
                          key={i}
                          {...getLineProps({ line })}
                          className={`flex px-3 -mx-3 ${
                            isCited
                              ? 'bg-[#C8F169]/22 border-l-2 border-[#171717]'
                              : 'border-l-2 border-transparent'
                          }`}
                        >
                          <span className="w-9 shrink-0 select-none pr-3 text-right text-[10.5px] text-[#787872]">
                            {lineNo}
                          </span>
                          <span className="flex-1 whitespace-pre">
                            {line.map((token, key) => (
                              <span key={key} {...getTokenProps({ token })} />
                            ))}
                          </span>
                        </div>
                      );
                    })}
                  </pre>
                )}
              </Highlight>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
