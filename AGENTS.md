# AGENTS.md

Entry point for agents working in this repo. Read this before exploring.

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues on this repo's `origin`, driven by the `gh`
CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical state roles, label strings unchanged: `needs-triage`, `needs-info`,
`ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: read `GLOSSARY.md` and `docs/adr/` before exploring; proceed
silently if absent. See `docs/agents/domain.md`.

### Checks

Run `python3 scripts/check_repo.py` before pushing; CI
(`.github/workflows/validate.yml`) runs the same script on every push to `main` and
on PRs.

### Comments

This code is read by a beginner as well as by an agent, and the comments are part
of the deliverable. Three rules:

1. **Every module opens with a header** saying what it is, who calls it, and what
   it talks to (DOM, network, storage, or nothing). Name the failure mode where
   there is one — which id, which stored value, which ordering assumption.
2. **Every exported function carries JSDoc** (or a docstring): parameters, return
   value, and the contract in prose. `@param`/`@returns` are for the shape; the
   prose is for the part a signature cannot say.
3. **Comment the why, not the what.** Explain a magic constant, a non-obvious
   branch, a language or platform behaviour, or an assumption that would break on
   edit. Never restate the line below: "increment i" is noise even for a beginner,
   "advance past the caret prefix" is not.

Design rationale that is worth remembering beyond the file belongs in `docs/adr/`,
not in a comment. `docs/reading-the-code.md` is the suggested reading order; keep
it in step when a module is added or renamed.

## New-repo setup

This repo is a template. When a copy is created from it, run
`python3 scripts/bootstrap.py` once — GitHub copies files, not labels or tracker
state. It is idempotent; re-running is safe.

## Conventions

- `main` is the only long-lived branch; work happens on short-lived branches or
  straight to `main` for a solo repo.
- Commit messages: imperative subject, body explains the why when it isn't obvious.
- Never commit `.env` files or credentials.
