#!/usr/bin/env python3
"""Repo sanity checks: valid HTML, and backticked paths in the docs that resolve.

What is NOT checked, so nobody assumes more cover than there is: markdown links
(`[text](path)` in parentheses) are not parsed — `LINK_RE` only reads backticked
spans. Workflows are checked textually, not parsed as YAML: `check_workflows`
confirms the first non-comment line is `name:` and that each `python3 x.py` names
a real file, which does not prove the YAML is well-formed.

Stdlib only, so it runs identically locally and in CI:

    python3 scripts/check_repo.py

WHO CALLS THIS: .github/workflows/validate.yml on every push and PR, and
scripts/bootstrap.py once when a repo is created from the template.

WHAT IT TALKS TO: the filesystem only. No network, no `gh`, no node — which is
why it needs no setup step to run.

BEGINNER NOTE — the `from __future__ import annotations` line below makes type
hints lazy: `list[str]` and `str | None` are allowed on Python versions older
than 3.9/3.10 because they are never evaluated. It is a one-line portability
trick, not a feature you need to understand further.

Each check is a function returning a list of problem strings, and `main` runs
them all and prints whatever came back. Adding a check means writing one more
function and adding it to that list in `main` — nothing else changes.
"""

from __future__ import annotations

import re
import sys
from html.parser import HTMLParser
from pathlib import Path

# The repo root, derived from this file's own location (`scripts/../`), so the
# script works no matter which directory you run it from. `resolve()` turns the
# relative path into an absolute one first.
ROOT = Path(__file__).resolve().parent.parent

# HTML tags that never have a closing tag. Without this set, `<br>` and `<meta>`
# would be reported as unclosed forever.
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}

# Files whose backticked paths must exist on disk.
# (`DOC_FILES` is the set of documents to scan; `REQUIRED_FILES` is the set that
# must exist at all. They are the same list today, and were kept separate because
# a doc can be optional to scan but required to exist.)
DOC_FILES = [
    "README.md",
    "AGENTS.md",
    "docs/reading-the-code.md",
    "docs/agents/issue-tracker.md",
    "docs/agents/domain.md",
]
REQUIRED_FILES = ["README.md", "AGENTS.md", "docs/agents/issue-tracker.md", "docs/agents/domain.md"]
# Paths that live outside this repo or are example invocations, not real files.
# Anything starting with one of these is skipped rather than looked for on disk.
IGNORED_PREFIXES = ("http://", "https://", "~", "/", ".env", "gh ", "git ", "python3 ", "cd ", "open ")
# Created lazily by /domain-modeling, so their absence is correct by design
# (docs/agents/domain.md: "proceed silently if absent").
OPTIONAL_FILES = {"GLOSSARY.md", "GLOSSARY-MAP.md", "docs/adr"}
# Directories that never contain authored HTML we should validate.
SKIP_DIRS = {".git", "node_modules", "dist", "build", ".venv", "venv", "_site"}

# A backticked span in a markdown file: `like/this`.
LINK_RE = re.compile(r"`([^`\n]+)`")


class TagBalanceChecker(HTMLParser):
    """Collects unclosed / mismatched tags.

    A small state machine. Every opening tag is pushed onto a stack with the line
    it appeared on; every closing tag must pop the tag it matches. What is left
    on the stack at the end was never closed.

    `HTMLParser` is stdlib and lenient — it reports what it sees rather than
    validating a schema, which is exactly enough to catch a hand-edit typo.
    """

    def __init__(self) -> None:
        # `convert_charrefs=True` decodes entities before `handle_data`, so the
        # `<title>` text comes through as "Market & News" rather than "&amp;".
        super().__init__(convert_charrefs=True)
        # Each entry is (tag name, line number).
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
        # `pop` removes the most recent opening tag — last in, first out, which
        # is what nesting means.
        open_tag, line = self.stack.pop()
        if open_tag != tag:
            self.errors.append(
                f"line {self.getpos()[0]}: </{tag}> closes <{open_tag}> opened on line {line}"
            )

    def handle_data(self, data):
        # `<title>` can be split across several data callbacks, so this appends
        # rather than assigns.
        if self._in_title:
            self.title = (self.title or "") + data


def iter_html_files() -> list[Path]:
    # Every .html file in the repo, minus anything inside a build or vendor
    # directory. `relative_to(ROOT).parts` gives the path segments, so the check
    # is on directory names rather than a fragile substring match.
    return sorted(
        p
        for p in ROOT.rglob("*.html")
        if not any(part in SKIP_DIRS for part in p.relative_to(ROOT).parts)
    )


def check_html() -> list[str]:
    """Validate every authored HTML file: doctype, charset, closing tag, nesting, title."""
    problems: list[str] = []
    for path in iter_html_files():
        rel = path.relative_to(ROOT)
        # `errors="replace"` keeps a bad byte from crashing the check on a file
        # we only need to read structurally.
        text = path.read_text(encoding="utf-8", errors="replace")

        # `lstrip().lower()` tolerates leading whitespace and a lower-case
        # doctype, both of which browsers accept.
        if not text.lstrip().lower().startswith("<!doctype html>"):
            problems.append(f"{rel}: missing <!DOCTYPE html>")
        if "charset" not in text.lower():
            problems.append(f"{rel}: missing charset declaration")
        if not text.rstrip().endswith("</html>"):
            problems.append(f"{rel}: does not end with </html>")

        checker = TagBalanceChecker()
        # `feed` takes the text piece by piece internally; `close` flushes any
        # buffered data at the end of the document.
        checker.feed(text)
        checker.close()
        problems.extend(f"{rel}: {e}" for e in checker.errors)
        # Whatever is still on the stack was opened and never closed.
        problems.extend(
            f"{rel}: <{tag}> opened on line {line} is never closed"
            for tag, line in checker.stack
        )
        if not (checker.title or "").strip():
            problems.append(f"{rel}: missing or empty <title>")
    return problems


def check_files() -> list[str]:
    problems = [f"{rel} is missing" for rel in REQUIRED_FILES if not (ROOT / rel).exists()]
    # The scripts are invoked as `./scripts/...` in places, so the executable bit
    # matters. `st_mode & 0o111` tests any of the three execute bits.
    for rel in ("scripts/check_repo.py", "scripts/bootstrap.py"):
        path = ROOT / rel
        if path.exists() and not (path.stat().st_mode & 0o111):
            problems.append(f"{rel} is not executable (chmod +x)")
    return problems


def check_docs() -> list[str]:
    """Every backticked path in the docs must exist, apart from known non-paths."""
    problems: list[str] = []
    for rel in DOC_FILES:
        path = ROOT / rel
        if not path.exists():
            continue  # reported by check_files
        for match in LINK_RE.finditer(path.read_text(encoding="utf-8")):
            target = match.group(1).strip()
            if not target or target.startswith(IGNORED_PREFIXES):
                continue
            # A backticked span often holds a command or a phrase rather than a
            # path; anything with a space or shell metacharacter is not a path.
            if any(c in target for c in " \t*<>|$") or target.endswith(">"):
                continue
            # Only file types we plausibly reference by path are checked. `.js`,
            # `.css` and `.json` are here because the docs point at real source
            # files, and a renamed module should fail this check rather than
            # leaving a dead pointer in the reading guide.
            if Path(target).suffix not in {".md", ".html", ".yml", ".py", ".txt", ".js", ".css", ".json"}:
                continue
            if target in OPTIONAL_FILES or target.rstrip("/") in OPTIONAL_FILES:
                continue
            if not (ROOT / target).exists():
                problems.append(f"{rel}: refers to missing file `{target}`")
    return problems


def check_workflows() -> list[str]:
    """Workflows present must reference scripts that exist, and start with `name:`.

    This is a textual check, not a YAML parse: it catches a deleted script and a
    missing `name:`, and it does not catch bad indentation.
    """
    problems: list[str] = []
    wf_dir = ROOT / ".github" / "workflows"
    if not wf_dir.is_dir():
        return problems
    # `*.y*ml` matches .yml and .yaml — the same glob the Actions runner accepts.
    for path in sorted(wf_dir.glob("*.y*ml")):
        text = path.read_text(encoding="utf-8")
        # Leading comments and blank lines are legal YAML, and a file-level
        # banner is worth having, so `name:` is looked for on the first line that
        # is neither.
        first = next(
            (line for line in text.splitlines() if line.strip() and not line.strip().startswith("#")),
            "",
        )
        if not first.startswith("name:"):
            problems.append(f"{path.relative_to(ROOT)}: missing leading `name:`")
        # Every `python3 some/script.py` in a workflow must point at a real file.
        # A regex rather than a YAML parser, because this needs PyYAML otherwise
        # and the rule being enforced is textual anyway.
        for rel in re.findall(r"python3 ([\w./-]+\.py)", text):
            if not (ROOT / rel).exists():
                problems.append(f"{path.relative_to(ROOT)}: calls missing script `{rel}`")
    return problems


def check_reading_order() -> list[str]:
    """Every js/ and scripts/ module must appear in the reading-order doc.

    The doc is prose, so no check can tell whether a description is true. What it
    can do is notice a module the doc has never heard of — which is what happens
    after a rename or an addition, and what makes the guide rot silently.
    """
    doc = ROOT / "docs" / "reading-the-code.md"
    if not doc.exists():
        return []
    text = doc.read_text(encoding="utf-8")
    modules = sorted(
        [*(ROOT / "js").glob("*.js"), *(ROOT / "scripts").glob("*.js")]
    )
    return [
        f"docs/reading-the-code.md: does not mention `{path.relative_to(ROOT).as_posix()}`"
        for path in modules
        if f"`{path.relative_to(ROOT).as_posix()}`" not in text
    ]


def main() -> int:
    # `+` concatenates the four lists, so every check runs even when an earlier
    # one found problems: one run should report everything, not the first thing.
    problems = check_files() + check_html() + check_docs() + check_workflows() + check_reading_order()
    if problems:
        print("FAILED:")
        for p in problems:
            print(f"  - {p}")
        return 1
    html_count = len(iter_html_files())
    print(
        f"OK: {html_count} HTML file(s) parse, docs links resolve, "
        f"workflows reference existing scripts, reading order covers every module."
    )
    return 0


# The convention: a module guarded this way does nothing when imported, and runs
# when executed. `sys.exit(0)` means success, `sys.exit(1)` means CI fails.
if __name__ == "__main__":
    sys.exit(main())
