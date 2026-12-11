# Static vanilla site, no build step

The dashboard is plain `index.html`, `styles.css`, and ES modules under `js/`, served as-is. We rejected a framework and bundler because the point of this repo is to exercise spec → ticket → implement discipline, and a toolchain would add a second axis of failure while making `scripts/check_repo.py`'s HTML validation meaningless. Consequence: no JSX, no imports needing resolution; every module must be a browser-native ES module.
