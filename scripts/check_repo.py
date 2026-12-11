#!/usr/bin/env python3
"""Repo sanity checks: valid HTML and no broken local links in the docs.

Stdlib only, so it runs identically locally and in CI:

    python3 scripts/check_repo.py
"""

from __future__ import annotations

import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}

# Files whose backticked paths must exist on disk.
DOC_FILES = ["README.md", "AGENTS.md", "docs/agents/issue-tracker.md", "docs/agents/domain.md"]
REQUIRED_FILES = ["README.md", "AGENTS.md", "docs/agents/issue-tracker.md", "docs/agents/domain.md"]
# Paths that live outside this repo or are example invocations, not real files.
IGNORED_PREFIXES = ("http://", "https://", "~", "/", ".env", "gh ", "git ", "python3 ", "cd ", "open ")
# Created lazily by /domain-modeling, so their absence is correct by design
# (docs/agents/domain.md: "proceed silently if absent").
OPTIONAL_FILES = {"GLOSSARY.md", "GLOSSARY-MAP.md", "docs/adr"}
# Directories that never contain authored HTML we should validate.
SKIP_DIRS = {".git", "node_modules", "dist", "build", ".venv", "venv", "_site"}

LINK_RE = re.compile(r"`([^`\n]+)`")


class TagBalanceChecker(HTMLParser):
    """Collects unclosed / mismatched tags."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, int]] = []
        self.errors: list[str] = []
        self.title: str | None = None
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self._in_title = True
        if tag not in VOID_TAGS:
            self.stack.append((tag, self.getpos()[0]))

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        if tag in VOID_TAGS:
            return
        if not self.stack:
            self.errors.append(f"line {self.getpos()[0]}: </{tag}> without opening tag")
            return
        open_tag, line = self.stack.pop()
        if open_tag != tag:
            self.errors.append(
                f"line {self.getpos()[0]}: </{tag}> closes <{open_tag}> opened on line {line}"
            )

    def handle_data(self, data):
        if self._in_title:
            self.title = (self.title or "") + data


def iter_html_files() -> list[Path]:
    return sorted(
        p
        for p in ROOT.rglob("*.html")
        if not any(part in SKIP_DIRS for part in p.relative_to(ROOT).parts)
    )


def check_html() -> list[str]:
    problems: list[str] = []
    for path in iter_html_files():
        rel = path.relative_to(ROOT)
        text = path.read_text(encoding="utf-8", errors="replace")

        if not text.lstrip().lower().startswith("<!doctype html>"):
            problems.append(f"{rel}: missing <!DOCTYPE html>")
        if "charset" not in text.lower():
            problems.append(f"{rel}: missing charset declaration")
        if not text.rstrip().endswith("</html>"):
            problems.append(f"{rel}: does not end with </html>")

        checker = TagBalanceChecker()
        checker.feed(text)
        checker.close()
        problems.extend(f"{rel}: {e}" for e in checker.errors)
        problems.extend(
            f"{rel}: <{tag}> opened on line {line} is never closed"
            for tag, line in checker.stack
        )
        if not (checker.title or "").strip():
            problems.append(f"{rel}: missing or empty <title>")
    return problems


def check_files() -> list[str]:
    problems = [f"{rel} is missing" for rel in REQUIRED_FILES if not (ROOT / rel).exists()]
    for rel in ("scripts/check_repo.py", "scripts/bootstrap.py"):
        path = ROOT / rel
        if path.exists() and not (path.stat().st_mode & 0o111):
            problems.append(f"{rel} is not executable (chmod +x)")
    return problems


def check_docs() -> list[str]:
    problems: list[str] = []
    for rel in DOC_FILES:
        path = ROOT / rel
        if not path.exists():
            continue  # reported by check_files
        for match in LINK_RE.finditer(path.read_text(encoding="utf-8")):
            target = match.group(1).strip()
            if not target or target.startswith(IGNORED_PREFIXES):
                continue
            if any(c in target for c in " \t*<>|$") or target.endswith(">"):
                continue
            if Path(target).suffix not in {".md", ".html", ".yml", ".py", ".txt"}:
                continue
            if target in OPTIONAL_FILES or target.rstrip("/") in OPTIONAL_FILES:
                continue
            if not (ROOT / target).exists():
                problems.append(f"{rel}: refers to missing file `{target}`")
    return problems


def check_workflows() -> list[str]:
    """Workflows present must reference files that exist and parse as YAML-ish."""
    problems: list[str] = []
    wf_dir = ROOT / ".github" / "workflows"
    if not wf_dir.is_dir():
        return problems
    for path in sorted(wf_dir.glob("*.y*ml")):
        text = path.read_text(encoding="utf-8")
        if not text.strip().startswith("name:"):
            problems.append(f"{path.relative_to(ROOT)}: missing leading `name:`")
        for rel in re.findall(r"python3 ([\w./-]+\.py)", text):
            if not (ROOT / rel).exists():
                problems.append(f"{path.relative_to(ROOT)}: calls missing script `{rel}`")
    return problems


def main() -> int:
    problems = check_files() + check_html() + check_docs() + check_workflows()
    if problems:
        print("FAILED:")
        for p in problems:
            print(f"  - {p}")
        return 1
    html_count = len(iter_html_files())
    print(
        f"OK: {html_count} HTML file(s) parse, docs links resolve, "
        f"workflows reference existing scripts."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
