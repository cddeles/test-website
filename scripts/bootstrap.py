#!/usr/bin/env python3
"""Post-template setup for a repo created from the starter template.

GitHub templates copy files only: labels, issues, and secrets stay behind. Run this
once after cloning a new repo made from the template. Idempotent — safe to re-run.

    python3 scripts/bootstrap.py
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import NoReturn

ROOT = Path(__file__).resolve().parent.parent

# Labels the engineering skills expect (wayfinder charting, triage vocabulary).
LABELS = [
    ("wayfinder:map", "6E6EFF", "wayfinder"),
    ("wayfinder:research", "6E6EFF", "wayfinder"),
    ("wayfinder:prototype", "6E6EFF", "wayfinder"),
    ("wayfinder:grilling", "6E6EFF", "wayfinder"),
    ("wayfinder:task", "6E6EFF", "wayfinder"),
    ("needs-triage", "d876e3", "Triage: not yet assessed"),
    ("needs-info", "d876e3", "Triage: waiting on more information"),
    ("ready-for-human", "0e8a16", "Triage: needs a human, not an agent"),
]


def run(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, cwd=ROOT, text=True, capture_output=True, check=check)


def fail(msg: str) -> NoReturn:
    print(f"bootstrap: FAILED — {msg}")
    sys.exit(1)


def step(msg: str) -> None:
    print(f"  - {msg}")


def main() -> int:
    print("bootstrap: configuring repo\n")

    if shutil.which("gh") is None:
        fail("`gh` CLI not found. Install it: https://cli.github.com")

    auth = run(["gh", "auth", "status"], check=False)
    if auth.returncode != 0:
        fail("`gh` is not authenticated. Run `gh auth login` first.")

    try:
        repo = run(["gh", "repo", "view", "--json", "nameWithOwner,visibility"]).stdout
    except subprocess.CalledProcessError:
        fail(
            "cannot resolve a GitHub repo from this directory.\n"
            "    Add the remote first: git remote add origin <url> && git fetch"
        )
    meta = json.loads(repo)
    owner_repo = meta["nameWithOwner"]
    step(f"repo: {owner_repo} ({meta['visibility'].lower()})")

    origin = run(["git", "remote", "get-url", "origin"], check=False).stdout.strip()
    if not origin:
        fail("no `origin` remote; add one with: git remote add origin <url>")
    step(f"origin: {origin}")

    branch = run(["git", "rev-parse", "--abbrev-ref", "HEAD"]).stdout.strip()
    step(f"branch: {branch}")

    name = owner_repo.split("/")[1]
    readme = ROOT / "README.md"
    if readme.exists():
        lines = readme.read_text(encoding="utf-8").splitlines()
        if lines and lines[0].startswith("# ") and lines[0][2:].strip() != name:
            lines[0] = f"# {name}"
            readme.write_text("\n".join(lines) + "\n", encoding="utf-8")
            step(f"README title: set to {name}")
        if lines and lines[0].startswith("# "):
            # keep the clone URL in the README pointed at this repo
            text = readme.read_text(encoding="utf-8")
            fixed = re.sub(
                r"https://github\.com/[\w.-]+/[\w.-]+\.git",
                f"https://github.com/{owner_repo}.git",
                text,
            )
            if fixed != text:
                readme.write_text(fixed, encoding="utf-8")
                step("README clone URL: set to this repo")

    # The snapshot loader reads the `data` branch from raw.githubusercontent.com
    # (ADR-0002); a copy still names the template's repo until this runs.
    loader = ROOT / "js" / "snapshot.js"
    if loader.exists():
        text = loader.read_text(encoding="utf-8")
        fixed = re.sub(
            r"https://raw\.githubusercontent\.com/[\w.-]+/[\w.-]+/data/data",
            f"https://raw.githubusercontent.com/{owner_repo}/data/data",
            text,
        )
        if fixed != text:
            loader.write_text(fixed, encoding="utf-8")
            step(f"snapshot URL: set to {owner_repo}")

    # A freshly created repo has no git identity; without one the first commit
    # fails. Set a repo-local identity from the authenticated GitHub user.
    if not run(["git", "config", "user.email"], check=False).stdout.strip():
        user_raw = run(["gh", "api", "user"]).stdout
        user = json.loads(user_raw)
        gh_name = user.get("name") or user["login"]
        gh_email = f"{user['id']}+{user['login']}@users.noreply.github.com"
        run(["git", "config", "user.name", gh_name])
        run(["git", "config", "user.email", gh_email])
        step(f"git identity: {gh_name} <{gh_email}> (repo-local)")

    existing = json.loads(run(["gh", "label", "list", "--json", "name", "--limit", "200"]).stdout)
    have = {label["name"] for label in existing}
    created = 0
    for name, color, desc in LABELS:
        if name in have:
            continue
        result = run(["gh", "label", "create", name, "--color", color, "--description", desc], check=False)
        if result.returncode != 0:
            step(f"label {name}: FAILED — {result.stderr.strip()}")
            continue
        created += 1
    step(f"labels: {created} created, {len(LABELS) - created} already present")

    check = run([sys.executable, "scripts/check_repo.py"], check=False)
    if check.returncode != 0:
        print(check.stdout.rstrip())
        fail("repo checks did not pass (see above)")
    step(check.stdout.strip())

    print(
        f"\nbootstrap: ready.\n"
        f"  Repo {owner_repo} on `{branch}` is wired up: issues, labels, CI.\n"
        f"  Start with /grilling, or /wayfinder for multi-session work."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
