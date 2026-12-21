"""Repository architecture mapping: builds a real dependency graph from Tree-sitter imports."""

from __future__ import annotations

import posixpath
import re
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import PurePosixPath
from typing import Any

from app.db.mongodb import get_database


_JS_IMPORT_RE = re.compile(r"""(?:from\s+|require\s*\(\s*|import\s+)['"]([^'"]+)['"]""")
_PY_FROM_RE = re.compile(r"""^\s*from\s+([.\w]+)\s+import\b""")
_PY_IMPORT_RE = re.compile(r"""^\s*import\s+([\w.,\s]+)""")
_C_INCLUDE_RE = re.compile(r"""#\s*include\s*"([^"]+)"$""")
_JAVA_IMPORT_RE = re.compile(r"""^\s*import\s+(?:static\s+)?([\w.]+)\s*;""")
_GO_IMPORT_RE = re.compile(r'"([^"]+)"')


def _extract_raw_targets(language: str, imports: list[str]) -> list[str]:
    targets: list[str] = []
    for imp in imports:
        if language == "python":
            m = _PY_FROM_RE.match(imp)
            if m:
                targets.append(m.group(1))
                continue
            m = _PY_IMPORT_RE.match(imp)
            if m:
                for part in m.group(1).split(","):
                    mod = part.strip().split(" as ")[0].strip()
                    if mod:
                        targets.append(mod)
        elif language in {"javascript", "typescript"}:
            for m in _JS_IMPORT_RE.finditer(imp):
                targets.append(m.group(1))
        elif language in {"c", "cpp"}:
            m = re.search(r'#\s*include\s*"([^"]+)"', imp)
            if m:
                targets.append(m.group(1))
        elif language == "java":
            m = _JAVA_IMPORT_RE.match(imp)
            if m:
                targets.append(m.group(1))
        elif language == "go":
            for m in _GO_IMPORT_RE.finditer(imp):
                targets.append(m.group(1))
    return targets


def _resolve_target(source_path: str, language: str, raw_target: str, path_set: set[str]) -> str | None:
    src_dir = posixpath.dirname(source_path)

    # JS / TS relative imports
    if raw_target.startswith(".") and language in {"javascript", "typescript"}:
        base = posixpath.normpath(posixpath.join(src_dir, raw_target))
        candidates = [
            base,
            f"{base}.ts", f"{base}.tsx", f"{base}.js", f"{base}.jsx", f"{base}.mjs",
            f"{base}/index.ts", f"{base}/index.tsx", f"{base}/index.js", f"{base}/index.jsx",
        ]
        for c in candidates:
            if c in path_set:
                return c
        return None

    # Python imports (relative or dotted package)
    if language == "python":
        if raw_target.startswith("."):
            dots = len(raw_target) - len(raw_target.lstrip("."))
            remainder = raw_target.lstrip(".").replace(".", "/")
            base_dir = src_dir
            for _ in range(max(0, dots - 1)):
                base_dir = posixpath.dirname(base_dir)
            base = posixpath.normpath(posixpath.join(base_dir, remainder)) if remainder else base_dir
            for c in (f"{base}.py", f"{base}/__init__.py"):
                if c in path_set:
                    return c
            return None
        mod_path = raw_target.replace(".", "/")
        candidates = [f"{mod_path}.py", f"{mod_path}/__init__.py"]
        for c in candidates:
            if c in path_set:
                return c
        # Suffix match for repos with backend/app/... layout
        suffix_py = f"/{mod_path}.py"
        suffix_init = f"/{mod_path}/__init__.py"
        for p in path_set:
            if p.endswith(suffix_py) or p.endswith(suffix_init):
                return p
        return None

    # C / C++ local includes
    if language in {"c", "cpp"}:
        cand = posixpath.normpath(posixpath.join(src_dir, raw_target))
        if cand in path_set:
            return cand
        for p in path_set:
            if p.endswith(f"/{raw_target}") or p == raw_target:
                return p
        return None

    # Java imports
    if language == "java":
        rel = raw_target.replace(".", "/") + ".java"
        for p in path_set:
            if p.endswith(rel):
                return p
        return None

    # Go package imports (match suffix folder)
    if language == "go":
        tail = raw_target.split("/")[-1]
        for p in path_set:
            if p.endswith(".go") and posixpath.basename(posixpath.dirname(p)) == tail:
                return p
        return None

    return None


def build_dependency_graph(repo_id: str, files: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute dependency graph nodes, edges, and summary topology metrics."""
    path_set = {f["path"] for f in files}
    in_deg: dict[str, int] = defaultdict(int)
    out_deg: dict[str, int] = defaultdict(int)
    edge_keys: set[tuple[str, str]] = set()
    edges: list[dict[str, str]] = []

    for f in files:
        src = f["path"]
        lang = f.get("language", "text")
        raw_imports = f.get("imports", []) or []
        for target in _extract_raw_targets(lang, raw_imports):
            resolved = _resolve_target(src, lang, target, path_set)
            if resolved and resolved != src and (src, resolved) not in edge_keys:
                edge_keys.add((src, resolved))
                edges.append({"source": src, "target": resolved, "import_text": target})
                out_deg[src] += 1
                in_deg[resolved] += 1

    nodes: list[dict[str, Any]] = []
    for f in files:
        path = f["path"]
        directory = str(PurePosixPath(path).parent)
        nodes.append({
            "id": path,
            "label": PurePosixPath(path).name,
            "language": f.get("language", "text"),
            "directory": "" if directory == "." else directory,
            "line_count": int(f.get("line_count", 0)),
            "symbol_count": int(f.get("symbol_count", len(f.get("symbols", [])))),
            "in_degree": in_deg[path],
            "out_degree": out_deg[path],
        })

    most_imported = sorted(nodes, key=lambda n: n["in_degree"], reverse=True)[:5]
    most_connected = sorted(nodes, key=lambda n: n["in_degree"] + n["out_degree"], reverse=True)[:5]
    return {
        "repo_id": repo_id,
        "nodes": nodes,
        "edges": edges,
        "stats": {
            "total_nodes": len(nodes),
            "total_edges": len(edges),
            "isolated_nodes": sum(1 for n in nodes if n["in_degree"] == 0 and n["out_degree"] == 0),
            "top_imported_files": [{"path": n["id"], "in_degree": n["in_degree"]} for n in most_imported if n["in_degree"] > 0],
            "hub_files": [{"path": n["id"], "degree": n["in_degree"] + n["out_degree"]} for n in most_connected if n["in_degree"] + n["out_degree"] > 0],
        },
        "generated_at": datetime.now(timezone.utc),
    }


async def rebuild_and_store_graph(repo_id: str) -> dict[str, Any]:
    db = get_database()
    cursor = db.repo_files.find(
        {"repo_id": repo_id, "indexing_status": "indexed"},
        {"path": 1, "language": 1, "line_count": 1, "symbol_count": 1, "imports": 1, "_id": 0},
    )
    files = await cursor.to_list(length=2000)
    graph = build_dependency_graph(repo_id, files)
    await db.repo_graphs.update_one(
        {"repo_id": repo_id},
        {"$set": graph},
        upsert=True,
    )
    return graph


async def get_repo_graph(repo_id: str) -> dict[str, Any]:
    db = get_database()
    graph = await db.repo_graphs.find_one({"repo_id": repo_id}, {"_id": 0})
    if not graph:
        graph = await rebuild_and_store_graph(repo_id)
    return graph
