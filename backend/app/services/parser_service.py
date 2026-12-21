"""Tree-sitter multi-language code parser service."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from pathlib import PurePosixPath
from typing import Any

from tree_sitter import Language, Node, Parser

logger = logging.getLogger(__name__)


@dataclass
class ParsedSymbol:
    name: str
    kind: str  # function, class, method, struct, interface, enum, variable, rule
    signature: str
    start_line: int  # 1-based inclusive
    end_line: int    # 1-based inclusive
    code: str
    parent: str | None = None


@dataclass
class ParsedFile:
    file_path: str
    language: str
    line_count: int
    symbols: list[ParsedSymbol] = field(default_factory=list)
    imports: list[str] = field(default_factory=list)
    parser_used: str = "tree-sitter"


EXTENSION_TO_LANGUAGE: dict[str, str] = {
    ".py": "python",
    ".pyi": "python",
    ".java": "java",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".mts": "typescript",
    ".cts": "typescript",
    ".tsx": "tsx",
    ".c": "c",
    ".h": "c",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".hpp": "cpp",
    ".hh": "cpp",
    ".hxx": "cpp",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".go": "go",
    ".json": "json",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".toml": "toml",
    ".md": "markdown",
    ".txt": "text",
    ".sh": "bash",
    ".sql": "sql",
    ".env.example": "config",
    ".dockerfile": "dockerfile",
}

TREE_SITTER_LANGUAGES = {"python", "java", "javascript", "typescript", "tsx", "c", "cpp", "html", "css", "go"}


def detect_language(file_path: str) -> str:
    lower_name = PurePosixPath(file_path).name.lower()
    if lower_name == "dockerfile":
        return "dockerfile"
    if lower_name.endswith(".env.example"):
        return "config"
    if lower_name in {"makefile", "cmakelists.txt"}:
        return "config"
    suffix = PurePosixPath(file_path).suffix.lower()
    return EXTENSION_TO_LANGUAGE.get(suffix, "text")


class TreeSitterParserService:
    """Loads Tree-sitter grammars lazily and extracts semantic AST symbols & imports."""

    def __init__(self) -> None:
        self._languages: dict[str, Language | None] = {}

    def _get_language(self, lang: str) -> Language | None:
        if lang in self._languages:
            return self._languages[lang]

        loaded: Language | None = None
        try:
            if lang == "python":
                import tree_sitter_python as mod
                loaded = Language(mod.language())
            elif lang == "java":
                import tree_sitter_java as mod
                loaded = Language(mod.language())
            elif lang == "javascript":
                import tree_sitter_javascript as mod
                loaded = Language(mod.language())
            elif lang == "typescript":
                import tree_sitter_typescript as mod
                loaded = Language(mod.language_typescript())
            elif lang == "tsx":
                import tree_sitter_typescript as mod
                loaded = Language(mod.language_tsx())
            elif lang == "c":
                import tree_sitter_c as mod
                loaded = Language(mod.language())
            elif lang == "cpp":
                import tree_sitter_cpp as mod
                loaded = Language(mod.language())
            elif lang == "html":
                import tree_sitter_html as mod
                loaded = Language(mod.language())
            elif lang == "css":
                import tree_sitter_css as mod
                loaded = Language(mod.language())
            elif lang == "go":
                import tree_sitter_go as mod
                loaded = Language(mod.language())
        except Exception as exc:
            logger.warning("Tree-sitter grammar for '%s' could not be loaded: %s", lang, exc)
            loaded = None

        self._languages[lang] = loaded
        return loaded

    def parse_file(self, file_path: str, content: str, language: str | None = None) -> ParsedFile:
        lang = language or detect_language(file_path)
        line_count = content.count("\n") + (1 if content else 0)

        if lang not in TREE_SITTER_LANGUAGES:
            return ParsedFile(
                file_path=file_path,
                language=lang,
                line_count=line_count,
                symbols=[],
                imports=[],
                parser_used="text",
            )

        ts_lang = self._get_language(lang)
        if ts_lang is None:
            return ParsedFile(
                file_path=file_path,
                language=lang,
                line_count=line_count,
                symbols=[],
                imports=[],
                parser_used="fallback-text",
            )

        source_bytes = content.encode("utf-8", errors="replace")
        parser = Parser(ts_lang)
        tree = parser.parse(source_bytes)
        root = tree.root_node

        symbols: list[ParsedSymbol] = []
        imports: list[str] = []

        if lang == "python":
            self._extract_python(root, source_bytes, symbols, imports)
        elif lang in {"javascript", "typescript", "tsx"}:
            self._extract_js_ts(root, source_bytes, symbols, imports)
        elif lang == "java":
            self._extract_java(root, source_bytes, symbols, imports)
        elif lang == "go":
            self._extract_go(root, source_bytes, symbols, imports)
        elif lang in {"c", "cpp"}:
            self._extract_c_cpp(root, source_bytes, symbols, imports)
        elif lang == "html":
            self._extract_html(root, source_bytes, symbols, imports)
        elif lang == "css":
            self._extract_css(root, source_bytes, symbols, imports)

        # Normalize display language for TSX
        display_lang = "typescript" if lang == "tsx" else lang
        return ParsedFile(
            file_path=file_path,
            language=display_lang,
            line_count=line_count,
            symbols=symbols,
            imports=list(dict.fromkeys(imports)),
            parser_used="tree-sitter",
        )

    @staticmethod
    def _node_text(node: Node, src: bytes) -> str:
        return src[node.start_byte:node.end_byte].decode("utf-8", errors="replace")

    @staticmethod
    def _signature_line(text: str, max_len: int = 180) -> str:
        first_lines: list[str] = []
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped:
                continue
            first_lines.append(stripped)
            if stripped.endswith("{") or stripped.endswith(":") or stripped.endswith(";") or len(" ".join(first_lines)) > max_len:
                break
        sig = " ".join(first_lines)
        return sig[:max_len] + ("..." if len(sig) > max_len else "")

    def _add_symbol(
        self,
        symbols: list[ParsedSymbol],
        node: Node,
        src: bytes,
        *,
        name: str,
        kind: str,
        parent: str | None = None,
    ) -> None:
        code = self._node_text(node, src)
        symbols.append(
            ParsedSymbol(
                name=name or "anonymous",
                kind=kind,
                signature=self._signature_line(code),
                start_line=node.start_point[0] + 1,
                end_line=node.end_point[0] + 1,
                code=code,
                parent=parent,
            )
        )

    def _extract_python(self, root: Node, src: bytes, symbols: list[ParsedSymbol], imports: list[str]) -> None:
        def walk(node: Node, current_class: str | None = None) -> None:
            for child in node.children:
                ntype = child.type
                if ntype in {"import_statement", "import_from_statement"}:
                    imports.append(self._node_text(child, src).strip())
                elif ntype == "decorated_definition":
                    # Preserve decorators with the underlying class/function
                    inner = child.child_by_field_name("definition")
                    if inner is not None:
                        name_node = inner.child_by_field_name("name")
                        name = self._node_text(name_node, src) if name_node else "anonymous"
                        if inner.type == "class_definition":
                            self._add_symbol(symbols, child, src, name=name, kind="class", parent=current_class)
                            body = inner.child_by_field_name("body")
                            if body:
                                walk(body, current_class=name)
                        elif inner.type == "function_definition":
                            kind = "method" if current_class else "function"
                            self._add_symbol(symbols, child, src, name=name, kind=kind, parent=current_class)
                elif ntype == "class_definition":
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "anonymous"
                    self._add_symbol(symbols, child, src, name=name, kind="class", parent=current_class)
                    body = child.child_by_field_name("body")
                    if body:
                        walk(body, current_class=name)
                elif ntype == "function_definition":
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "anonymous"
                    kind = "method" if current_class else "function"
                    self._add_symbol(symbols, child, src, name=name, kind=kind, parent=current_class)
                elif ntype == "expression_statement" and current_class is None:
                    # Capture top-level constant/variable assignments (e.g. ROUTER = APIRouter())
                    assign = child.children[0] if child.children else None
                    if assign and assign.type == "assignment":
                        left = assign.child_by_field_name("left")
                        if left and left.type == "identifier":
                            var_name = self._node_text(left, src)
                            if var_name.isupper() and len(self._node_text(child, src)) >= 12:
                                self._add_symbol(symbols, child, src, name=var_name, kind="variable")

        walk(root)

    def _extract_js_ts(self, root: Node, src: bytes, symbols: list[ParsedSymbol], imports: list[str]) -> None:
        def walk(node: Node, current_class: str | None = None) -> None:
            for child in node.children:
                ntype = child.type
                if ntype == "import_statement":
                    imports.append(self._node_text(child, src).strip())
                elif ntype == "export_statement":
                    walk(child, current_class=current_class)
                elif ntype in {"class_declaration", "abstract_class_declaration"}:
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "AnonymousClass"
                    self._add_symbol(symbols, child, src, name=name, kind="class", parent=current_class)
                    body = child.child_by_field_name("body")
                    if body:
                        walk(body, current_class=name)
                elif ntype in {"interface_declaration", "type_alias_declaration", "enum_declaration"}:
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "AnonymousType"
                    kind = "interface" if ntype == "interface_declaration" else "enum" if ntype == "enum_declaration" else "type"
                    self._add_symbol(symbols, child, src, name=name, kind=kind, parent=current_class)
                elif ntype in {"function_declaration", "generator_function_declaration"}:
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "anonymous"
                    self._add_symbol(symbols, child, src, name=name, kind="function", parent=current_class)
                elif ntype == "method_definition":
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "method"
                    self._add_symbol(symbols, child, src, name=name, kind="method", parent=current_class)
                elif ntype in {"lexical_declaration", "variable_declaration"}:
                    for decl in child.children:
                        if decl.type == "variable_declarator":
                            name_node = decl.child_by_field_name("name")
                            val_node = decl.child_by_field_name("value")
                            if name_node and val_node:
                                vname = self._node_text(name_node, src)
                                vtext = self._node_text(val_node, src)
                                if val_node.type in {"arrow_function", "function_expression", "function"}:
                                    self._add_symbol(symbols, child, src, name=vname, kind="function", parent=current_class)
                                elif "require(" in vtext:
                                    imports.append(self._node_text(child, src).strip())

        walk(root)

    def _extract_java(self, root: Node, src: bytes, symbols: list[ParsedSymbol], imports: list[str]) -> None:
        def walk(node: Node, current_class: str | None = None) -> None:
            for child in node.children:
                ntype = child.type
                if ntype in {"import_declaration", "package_declaration"}:
                    imports.append(self._node_text(child, src).strip())
                elif ntype in {"class_declaration", "interface_declaration", "enum_declaration", "record_declaration"}:
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "Anonymous"
                    kind = ntype.replace("_declaration", "")
                    self._add_symbol(symbols, child, src, name=name, kind=kind, parent=current_class)
                    body = child.child_by_field_name("body")
                    if body:
                        walk(body, current_class=name)
                elif ntype in {"method_declaration", "constructor_declaration"}:
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "method"
                    self._add_symbol(symbols, child, src, name=name, kind="method", parent=current_class)

        walk(root)

    def _extract_go(self, root: Node, src: bytes, symbols: list[ParsedSymbol], imports: list[str]) -> None:
        for child in root.children:
            ntype = child.type
            if ntype == "import_declaration":
                imports.append(self._node_text(child, src).strip())
            elif ntype == "function_declaration":
                name_node = child.child_by_field_name("name")
                name = self._node_text(name_node, src) if name_node else "func"
                self._add_symbol(symbols, child, src, name=name, kind="function")
            elif ntype == "method_declaration":
                name_node = child.child_by_field_name("name")
                recv_node = child.child_by_field_name("receiver")
                parent = self._node_text(recv_node, src).strip("() ") if recv_node else None
                name = self._node_text(name_node, src) if name_node else "method"
                self._add_symbol(symbols, child, src, name=name, kind="method", parent=parent)
            elif ntype == "type_declaration":
                for spec in child.children:
                    if spec.type == "type_spec":
                        name_node = spec.child_by_field_name("name")
                        type_node = spec.child_by_field_name("type")
                        name = self._node_text(name_node, src) if name_node else "type"
                        kind = "interface" if (type_node and type_node.type == "interface_type") else "struct" if (type_node and type_node.type == "struct_type") else "type"
                        self._add_symbol(symbols, spec, src, name=name, kind=kind)

    def _extract_c_cpp(self, root: Node, src: bytes, symbols: list[ParsedSymbol], imports: list[str]) -> None:
        def _find_func_name(declarator: Node | None) -> str:
            if declarator is None:
                return "function"
            if declarator.type in {"identifier", "field_identifier", "qualified_identifier"}:
                return self._node_text(declarator, src)
            inner = declarator.child_by_field_name("declarator")
            if inner is not None:
                return _find_func_name(inner)
            for c in declarator.children:
                if c.type in {"identifier", "field_identifier", "qualified_identifier"}:
                    return self._node_text(c, src)
            return "function"

        def walk(node: Node, current_class: str | None = None) -> None:
            for child in node.children:
                ntype = child.type
                if ntype == "preproc_include":
                    imports.append(self._node_text(child, src).strip())
                elif ntype in {"class_specifier", "struct_specifier"}:
                    name_node = child.child_by_field_name("name")
                    name = self._node_text(name_node, src) if name_node else "struct"
                    kind = "class" if ntype == "class_specifier" else "struct"
                    self._add_symbol(symbols, child, src, name=name, kind=kind, parent=current_class)
                    body = child.child_by_field_name("body")
                    if body:
                        walk(body, current_class=name)
                elif ntype == "namespace_definition":
                    body = child.child_by_field_name("body")
                    if body:
                        walk(body, current_class=current_class)
                elif ntype == "function_definition":
                    decl = child.child_by_field_name("declarator")
                    name = _find_func_name(decl)
                    kind = "method" if current_class else "function"
                    self._add_symbol(symbols, child, src, name=name, kind=kind, parent=current_class)
                elif ntype == "template_declaration":
                    walk(child, current_class=current_class)

        walk(root)

    def _extract_html(self, root: Node, src: bytes, symbols: list[ParsedSymbol], imports: list[str]) -> None:
        def walk(node: Node) -> None:
            for child in node.children:
                if child.type in {"element", "script_element", "style_element"}:
                    text = self._node_text(child, src)
                    if child.type == "script_element":
                        src_match = re.search(r'src=["\']([^"\']+)["\']', text)
                        if src_match:
                            imports.append(f'script:{src_match.group(1)}')
                        self._add_symbol(symbols, child, src, name="script_block", kind="script")
                    elif child.type == "style_element":
                        self._add_symbol(symbols, child, src, name="style_block", kind="style")
                    else:
                        first_line = text.splitlines()[0] if text else ""
                        if "<link" in first_line:
                            href_match = re.search(r'href=["\']([^"\']+)["\']', first_line)
                            if href_match:
                                imports.append(f'link:{href_match.group(1)}')
                        tag_match = re.match(r"<\s*([a-zA-Z0-9-]+)", first_line)
                        tag = tag_match.group(1).lower() if tag_match else ""
                        if tag in {"header", "nav", "main", "section", "article", "footer", "form"}:
                            id_match = re.search(r'id=["\']([^"\']+)["\']', first_line)
                            name = f"{tag}#{id_match.group(1)}" if id_match else tag
                            self._add_symbol(symbols, child, src, name=name, kind="section")
                        else:
                            walk(child)

        walk(root)

    def _extract_css(self, root: Node, src: bytes, symbols: list[ParsedSymbol], imports: list[str]) -> None:
        for child in root.children:
            if child.type == "import_statement":
                imports.append(self._node_text(child, src).strip())
            elif child.type == "rule_set":
                selectors = child.child_by_field_name("selectors") or (child.children[0] if child.children else None)
                name = self._node_text(selectors, src).strip()[:80] if selectors else "rule"
                self._add_symbol(symbols, child, src, name=name, kind="rule")
            elif child.type == "media_statement":
                text = self._node_text(child, src)
                first = text.splitlines()[0].strip() if text else "@media"
                self._add_symbol(symbols, child, src, name=first[:80], kind="media_rule")


parser_service = TreeSitterParserService()
