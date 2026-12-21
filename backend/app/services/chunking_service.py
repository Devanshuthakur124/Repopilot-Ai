"""Syntax-aware semantic code chunking service."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Any

from app.config import get_settings
from app.services.parser_service import ParsedFile, ParsedSymbol


@dataclass
class CodeChunk:
    chunk_id: str
    repo_id: str
    owner_id: str
    file_path: str
    language: str
    symbol_name: str | None
    symbol_kind: str | None
    signature: str | None
    parent_symbol: str | None
    start_line: int
    end_line: int
    code: str
    embedding_text: str
    content_hash: str
    metadata: dict[str, Any]


def _make_chunk_id(repo_id: str, file_path: str, start_line: int, end_line: int, content_hash: str) -> str:
    raw = f"{repo_id}:{file_path}:{start_line}:{end_line}:{content_hash[:12]}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


def _hash_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()


def _format_embedding_text(
    *,
    file_path: str,
    language: str,
    symbol_name: str | None,
    symbol_kind: str | None,
    signature: str | None,
    parent_symbol: str | None,
    code: str,
) -> str:
    header_parts = [f"File: {file_path}", f"Language: {language}"]
    if parent_symbol:
        header_parts.append(f"Parent: {parent_symbol}")
    if symbol_name:
        header_parts.append(f"Symbol: {symbol_kind or 'symbol'} {symbol_name}")
    if signature:
        header_parts.append(f"Signature: {signature}")
    return "\n".join(header_parts) + "\n\n" + code


def _split_oversized_block(
    *,
    repo_id: str,
    owner_id: str,
    file_path: str,
    language: str,
    text: str,
    start_line: int,
    symbol_name: str | None,
    symbol_kind: str | None,
    signature: str | None,
    parent_symbol: str | None,
    max_chars: int,
    overlap_lines: int = 4,
) -> list[CodeChunk]:
    lines = text.splitlines()
    if not lines:
        return []

    chunks: list[CodeChunk] = []
    idx = 0
    part = 1
    while idx < len(lines):
        buf: list[str] = []
        char_len = 0
        chunk_start_offset = idx
        while idx < len(lines):
            line = lines[idx]
            add_len = len(line) + 1
            if buf and char_len + add_len > max_chars:
                break
            buf.append(line)
            char_len += add_len
            idx += 1

        chunk_code = "\n".join(buf)
        c_start = start_line + chunk_start_offset
        c_end = c_start + len(buf) - 1
        c_hash = _hash_text(chunk_code)
        display_name = f"{symbol_name} (part {part})" if symbol_name and (idx < len(lines) or part > 1) else symbol_name
        chunks.append(
            CodeChunk(
                chunk_id=_make_chunk_id(repo_id, file_path, c_start, c_end, c_hash),
                repo_id=repo_id,
                owner_id=owner_id,
                file_path=file_path,
                language=language,
                symbol_name=display_name,
                symbol_kind=symbol_kind,
                signature=signature,
                parent_symbol=parent_symbol,
                start_line=c_start,
                end_line=c_end,
                code=chunk_code,
                embedding_text=_format_embedding_text(
                    file_path=file_path,
                    language=language,
                    symbol_name=display_name,
                    symbol_kind=symbol_kind,
                    signature=signature,
                    parent_symbol=parent_symbol,
                    code=chunk_code,
                ),
                content_hash=c_hash,
                metadata={"split_part": part if part > 1 or idx < len(lines) else None},
            )
        )
        part += 1
        if idx < len(lines) and overlap_lines > 0:
            next_idx = max(chunk_start_offset + 1, idx - overlap_lines)
            idx = next_idx

    return chunks


def chunk_parsed_file(
    *,
    repo_id: str,
    owner_id: str,
    parsed: ParsedFile,
    content: str,
    max_chunk_chars: int | None = None,
    min_chunk_chars: int | None = None,
) -> list[CodeChunk]:
    """
    Create syntax-aware chunks preserving Tree-sitter AST boundaries and exact line ranges.
    Captures:
      - A module header chunk (imports/context) when imports exist
      - Each function, class, method, interface, struct, or rule symbol
      - Any uncovered lines between symbols (so nothing in a file is dropped)
      - Sliding line-window chunks for non-AST files (Markdown, YAML, JSON, SQL, etc.)
    """
    settings = get_settings()
    max_chars = max_chunk_chars or settings.max_chunk_chars
    min_chars = min_chunk_chars or settings.min_chunk_chars

    if not content or not content.strip():
        return []

    lines = content.splitlines()
    chunks: list[CodeChunk] = []

    if not parsed.symbols:
        return _split_oversized_block(
            repo_id=repo_id,
            owner_id=owner_id,
            file_path=parsed.file_path,
            language=parsed.language,
            text=content,
            start_line=1,
            symbol_name=None,
            symbol_kind="module",
            signature=None,
            parent_symbol=None,
            max_chars=max_chars,
            overlap_lines=6,
        )

    # Sort symbols deterministically by start line; prefer methods/functions directly inside classes
    # while keeping compact class headers when classes are huge.
    symbols_sorted: list[ParsedSymbol] = sorted(parsed.symbols, key=lambda s: (s.start_line, -(s.end_line - s.start_line)))
    covered_lines: set[int] = set()

    # Record imports chunk if substantial
    if parsed.imports:
        import_text = "\n".join(parsed.imports)
        if len(import_text.strip()) >= min(20, min_chars):
            # Approximate line range of imports
            first_import_line = 1
            for idx, ln in enumerate(lines, start=1):
                if ln.strip() == parsed.imports[0].splitlines()[0].strip():
                    first_import_line = idx
                    break
            last_import_line = first_import_line
            for imp in parsed.imports:
                first_ln = imp.splitlines()[0].strip()
                for idx in range(first_import_line, len(lines) + 1):
                    if lines[idx - 1].strip() == first_ln:
                        last_import_line = max(last_import_line, idx + len(imp.splitlines()) - 1)
                        break
            c_hash = _hash_text(import_text)
            chunks.append(
                CodeChunk(
                    chunk_id=_make_chunk_id(repo_id, parsed.file_path, first_import_line, last_import_line, c_hash),
                    repo_id=repo_id,
                    owner_id=owner_id,
                    file_path=parsed.file_path,
                    language=parsed.language,
                    symbol_name="imports",
                    symbol_kind="imports",
                    signature=f"{len(parsed.imports)} import statements",
                    parent_symbol=None,
                    start_line=first_import_line,
                    end_line=min(last_import_line, len(lines)),
                    code=import_text[:max_chars],
                    embedding_text=_format_embedding_text(
                        file_path=parsed.file_path,
                        language=parsed.language,
                        symbol_name="imports",
                        symbol_kind="imports",
                        signature=f"{len(parsed.imports)} imports",
                        parent_symbol=None,
                        code=import_text[:max_chars],
                    ),
                    content_hash=c_hash,
                    metadata={"import_count": len(parsed.imports)},
                )
            )
            for lno in range(first_import_line, min(last_import_line, len(lines)) + 1):
                covered_lines.add(lno)

    for sym in symbols_sorted:
        if len(sym.code.strip()) < min(20, min_chars):
            continue
        # If this is a large class that also has child method symbols extracted, emit the class header
        # separately so each method chunk stays focused without losing class-level context.
        has_extracted_children = any(s.parent == sym.name for s in symbols_sorted if s is not sym)
        if sym.kind in {"class", "interface", "struct"} and has_extracted_children and len(sym.code) > max_chars:
            first_child_line = min(s.start_line for s in symbols_sorted if s.parent == sym.name)
            header_end = max(sym.start_line, first_child_line - 1)
            header_code = "\n".join(lines[sym.start_line - 1:header_end]).strip()
            if header_code:
                c_hash = _hash_text(header_code)
                chunks.append(
                    CodeChunk(
                        chunk_id=_make_chunk_id(repo_id, parsed.file_path, sym.start_line, header_end, c_hash),
                        repo_id=repo_id,
                        owner_id=owner_id,
                        file_path=parsed.file_path,
                        language=parsed.language,
                        symbol_name=sym.name,
                        symbol_kind=f"{sym.kind}_header",
                        signature=sym.signature,
                        parent_symbol=sym.parent,
                        start_line=sym.start_line,
                        end_line=header_end,
                        code=header_code,
                        embedding_text=_format_embedding_text(
                            file_path=parsed.file_path,
                            language=parsed.language,
                            symbol_name=sym.name,
                            symbol_kind=sym.kind,
                            signature=sym.signature,
                            parent_symbol=sym.parent,
                            code=header_code,
                        ),
                        content_hash=c_hash,
                        metadata={"parser": parsed.parser_used},
                    )
                )
                for lno in range(sym.start_line, header_end + 1):
                    covered_lines.add(lno)
            continue

        # Skip redundant child chunks when the entire small class is already covered compactly
        if sym.parent and all(lno in covered_lines for lno in range(sym.start_line, sym.end_line + 1)):
            continue

        if len(sym.code) <= max_chars:
            c_hash = _hash_text(sym.code)
            chunks.append(
                CodeChunk(
                    chunk_id=_make_chunk_id(repo_id, parsed.file_path, sym.start_line, sym.end_line, c_hash),
                    repo_id=repo_id,
                    owner_id=owner_id,
                    file_path=parsed.file_path,
                    language=parsed.language,
                    symbol_name=sym.name,
                    symbol_kind=sym.kind,
                    signature=sym.signature,
                    parent_symbol=sym.parent,
                    start_line=sym.start_line,
                    end_line=sym.end_line,
                    code=sym.code,
                    embedding_text=_format_embedding_text(
                        file_path=parsed.file_path,
                        language=parsed.language,
                        symbol_name=sym.name,
                        symbol_kind=sym.kind,
                        signature=sym.signature,
                        parent_symbol=sym.parent,
                        code=sym.code,
                    ),
                    content_hash=c_hash,
                    metadata={"parser": parsed.parser_used},
                )
            )
        else:
            chunks.extend(
                _split_oversized_block(
                    repo_id=repo_id,
                    owner_id=owner_id,
                    file_path=parsed.file_path,
                    language=parsed.language,
                    text=sym.code,
                    start_line=sym.start_line,
                    symbol_name=sym.name,
                    symbol_kind=sym.kind,
                    signature=sym.signature,
                    parent_symbol=sym.parent,
                    max_chars=max_chars,
                )
            )
        for lno in range(sym.start_line, sym.end_line + 1):
            covered_lines.add(lno)

    # Capture meaningful uncovered blocks (e.g., module glue code, routes, exports)
    gap_start: int | None = None
    for lno in range(1, len(lines) + 1):
        if lno not in covered_lines:
            if gap_start is None:
                gap_start = lno
        elif gap_start is not None:
            gap_text = "\n".join(lines[gap_start - 1:lno - 1]).strip()
            if len(gap_text) >= min_chars:
                chunks.extend(
                    _split_oversized_block(
                        repo_id=repo_id,
                        owner_id=owner_id,
                        file_path=parsed.file_path,
                        language=parsed.language,
                        text=gap_text,
                        start_line=gap_start,
                        symbol_name=None,
                        symbol_kind="module_block",
                        signature=None,
                        parent_symbol=None,
                        max_chars=max_chars,
                    )
                )
            gap_start = None

    if gap_start is not None:
        gap_text = "\n".join(lines[gap_start - 1:]).strip()
        if len(gap_text) >= min_chars:
            chunks.extend(
                _split_oversized_block(
                    repo_id=repo_id,
                    owner_id=owner_id,
                    file_path=parsed.file_path,
                    language=parsed.language,
                    text=gap_text,
                    start_line=gap_start,
                    symbol_name=None,
                    symbol_kind="module_block",
                    signature=None,
                    parent_symbol=None,
                    max_chars=max_chars,
                )
            )

    # Deduplicate by chunk_id while preserving order
    unique: dict[str, CodeChunk] = {}
    for ch in chunks:
        unique.setdefault(ch.chunk_id, ch)
    return list(unique.values())
