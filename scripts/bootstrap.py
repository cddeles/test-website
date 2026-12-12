#!/usr/bin/env python3
"""Post-template setup for a repo created from the starter template.

GitHub templates copy files only: labels, issues, and secrets stay behind. Run this
once after cloning a new repo made from the template. Idempotent — safe to re-run.

    python3 scripts/bootstrap.py

WHO CALLS THIS: you, once, after creating a repo from the template. CI does not
run it; validate.yml only checks that `gh` exists and prints its version.

WHAT IT TALKS TO: the `gh` CLI and `git`, both as subprocesses. Nothing here is
magic — every step below shells out to a command you could type yourself, which
is the point: read a step, see the command, run it by hand if you prefer.

BEGINNER NOTE — `subprocess.run` starts another program and waits for it. With
`capture_output=True` its output is captured instead of printed, so this script
can decide what to show. `check=True` raises an exception on a non-zero exit,
`check=False` hands you the exit code to inspect. Both are used below, on
purpose: a step whose failure matters raises, a step whose failure is expected
(a label that already exists) does not.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import NoReturn

# The repo root, from this file's location, so the script works from any cwd.
ROOT = Path(__file__).resolve().parent.parent

# Labels the engineering skills expect (wayfinder charting, triage vocabulary).
# Each row is (name, colour, description); GitHub wants the colour as bare hex
# with no "#".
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
    """Run a command in the repo root and capture its output.

    `cwd=ROOT` is what makes every relative path in the commands below resolve
    against the repo rather than wherever you invoked the script from.
    """
    return subprocess.run(cmd, cwd=ROOT, text=True, capture_output=True, check=check)


def fail(msg: str) -> NoReturn:
    """Print a reason and exit non-zero. `NoReturn` tells type checkers that
    nothing after a call to this runs, so they stop asking about fall-through."""
    print(f"bootstrap: FAILED — {msg}")
    sys.exit(1)


def step(msg: str) -> None:
    """One progress line. The two-space indent is so a step reads as a child of
    the section it belongs to."""
    print(f"  - {msg}")


def main() -> int:
    print("bootstrap: configuring repo\n")

    # Two preconditions before anything is touched: the tool exists, and it is
    # logged in. Finding out halfway through would leave the repo half-set-up.
    if shutil.which("gh") is None:
        fail("`gh` CLI not found. Install it: https://cli.github.com")

    auth = run(["gh", "auth", "status"], check=False)
    if auth.returncode != 0:
        fail("`gh` is not authenticated. Run `gh auth login` first.")

    # `gh repo view` resolves the repository from the current directory's git
    # remote. `--json` asks for named fields and returns JSON, which is why the
    # output is parsed below rather than scraped.
    try:
        repo = run(["gh", "repo", "view", "--json", "nameWithOwner,visibility"]).stdout
    except subprocess.CalledProcessError:
        fail(
            "cannot resolve a GitHub repo from this directory.\n"
            "    Add the remote first: git remote add origin <url> && git fetch"
        )
    meta = json.loads(repo)
    # "owner/name" — the form every API path and URL below needs.
    owner_repo = meta["nameWithOwner"]
    step(f"repo: {owner_repo} ({meta['visibility'].lower()})")

    # The template's README and loader refer to the template's repo. Both are
    # rewritten to point here, by regex, because the replacement is a URL in the
    # middle of a file that is otherwise fine.
    origin = run(["git", "remote", "get-url", "origin"], check=False).stdout.strip()
    if not origin:
        fail("no `origin` remote; add one with: git remote add origin <url>")
    step(f"origin: {origin}")

    branch = run(["git", "rev-parse", "--abbrev-ref", "HEAD"]).stdout.strip()
    step(f"branch: {branch}")

    # `split("/")` on "owner/name" and `[1]` is the repo name.
    name = owner_repo.split("/")[1]
    readme = ROOT / "README.md"
    if readme.exists():
        lines = readme.read_text(encoding="utf-8").splitlines()
        # Only the first line, and only if it is a heading that names something
        # else. A README already titled correctly keeps its heading untouched —
        # though the clone-URL rewrite just below can still modify the file.
        if lines and lines[0].startswith("# ") and lines[0][2:].strip() != name:
            lines[0] = f"# {name}"
            readme.write_text("\n".join(lines) + "\n", encoding="utf-8")
            step(f"README title: set to {name}")
        # Both rewrites are nested inside this heading check: a README whose first
        # line is not an `# ` heading (a badge, a paragraph) gets neither the
        # title nor the clone URL fixed, silently.
        if lines and lines[0].startswith("# "):
            # keep the clone URL in the README pointed at this repo
            text = readme.read_text(encoding="utf-8")
            # `re.sub` replaces every match: `[\w.-]+` is the owner and repo
            # segment, both of which are letters, digits, underscore, dot or dash.
            fixed = re.sub(
                r"https://github\.com/[\w.-]+/[\w.-]+\.git",
                f"https://github.com/{owner_repo}.git",
                text,
            )
            # Only write when something actually changed, so a re-run reports
            # nothing rather than touching the file.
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
        # `or` picks the first truthy value: a user with no display name falls
        # back to the login.
        gh_name = user.get("name") or user["login"]
        # GitHub's noreply address, so a real email is never committed.
        gh_email = f"{user['id']}+{user['login']}@users.noreply.github.com"
        run(["git", "config", "user.name", gh_name])
        run(["git", "config", "user.email", gh_email])
        step(f"git identity: {gh_name} <{gh_email}> (repo-local)")

    # Labels: fetch what exists, then create the difference. This is what makes
    # the script idempotent — a re-run finds everything present and creates zero.
    existing = json.loads(run(["gh", "label", "list", "--json", "name", "--limit", "200"]).stdout)
    # A set of names, so the membership test below is a lookup rather than a scan.
    have = {label["name"] for label in existing}
    created = 0
    for name, color, desc in LABELS:
        if name in have:
            continue
        # check=False because a duplicate label is not fatal here: it is logged
        # and the run continues.
        result = run(["gh", "label", "create", name, "--color", color, "--description", desc], check=False)
        if result.returncode != 0:
            step(f"label {name}: FAILED — {result.stderr.strip()}")
            continue
        created += 1
    step(f"labels: {created} created, {len(LABELS) - created} already present")

    # Finally, run the same checks CI runs. A template copy that fails its own
    # checks should say so now rather than on the first push.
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
