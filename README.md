# test-website

> Template starter: GitHub remote wired, issue tracker configured, `gh`-driven
> ticket flow ready, CI validating docs and HTML. Replace this line when you
> fork this template for real work.

## Layout

```
/
├── AGENTS.md                  # agent entry point: tracker + domain doc conventions
├── README.md                  # this file
├── docs/agents/
│   ├── issue-tracker.md       # gh commands: create/read/link/claim/close
│   └── domain.md              # how GLOSSARY.md and docs/adr/ are consumed
├── scripts/
│   ├── bootstrap.py           # post-template setup: labels, remote, sanity checks
│   └── check_repo.py          # validates HTML + local doc links (also runs in CI)
└── .github/workflows/validate.yml
```

## First run after creating from the template

GitHub copies files only — labels, issues, and secrets do not come along. Run this
once, from the repo root:

```bash
python3 scripts/bootstrap.py
```

It verifies `gh` auth, resolves the repo from `origin`, creates the missing
`wayfinder:*` labels, and runs `scripts/check_repo.py`.

## Local checks

```bash
python3 scripts/check_repo.py     # same script CI runs
```

## Creating a new repo from this template

```bash
gh repo create <owner>/<name> --private --template <owner>/<this-template> --clone
cd <name> && python3 scripts/bootstrap.py
```

Then start with `/grilling` (or `/wayfinder` for multi-session work) — the repo is
already configured, nothing else to set up.

## Issues

Issues and specs live as GitHub issues, driven by the `gh` CLI. See
`docs/agents/issue-tracker.md` for the full command set.
