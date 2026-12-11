# AGENTS.md

Entry point for agents working in this repo. Read this before exploring.

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues on this repo's `origin`, driven by the `gh`
CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context layout: read `GLOSSARY.md` and `docs/adr/` before exploring; proceed
silently if absent. See `docs/agents/domain.md`.

### Checks

Run `python3 scripts/check_repo.py` before pushing; CI
(`.github/workflows/validate.yml`) runs the same script on every push to `main` and
on PRs.

## New-repo setup

This repo is a template. When a copy is created from it, run
`python3 scripts/bootstrap.py` once — GitHub copies files, not labels or tracker
state. It is idempotent; re-running is safe.

## Conventions

- `main` is the only long-lived branch; work happens on short-lived branches or
  straight to `main` for a solo repo.
- Commit messages: imperative subject, body explains the why when it isn't obvious.
- Never commit `.env` files or credentials.
