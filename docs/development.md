# Development

The workspace uses [Vite+](https://viteplus.dev) with pnpm. `vp install`, `vp check` (format, lint,
type-aware lint), `vp test` and `vp build` are built in; the rest are tasks in
[`vite.config.ts`](../vite.config.ts):

```sh
vp check                 # Oxfmt + Oxlint over the exhuman code
vp run typecheck         # tsc over every package
vp run test:public       # everything that runs without the character files (what CI runs)
vp run test              # all unit tests, with the character files when installed
vp run test:exh          # the real CLI, daemon, MCP and web UI end to end (skips without the files or Chrome)
vp run golden:check      # renders, GLBs and state against your local goldens
vp run readme:builtin    # rewrite the built-in lists from `exh catalog.list`
vp run licenses:check && vp run assets:audit --source-only
```

`vp run dev:env && source .exh-home/env` gives a checkout its own `EXH_HOME` and free ports, so
several checkouts can run daemons side by side. [AGENTS.md](../AGENTS.md) has the rules, above all
about keeping the character files, and anything rendered from them, out of Git.

## Pictures

The pictures in [`docs/images`](images) are the only renders and screenshots of the character in
Git. Each one is listed by name in `.gitignore` and by name and SHA-256 in
[`scripts/audit/readme-images.txt`](../scripts/audit/readme-images.txt). The asset audit rejects any
other image and any changed bytes, and `vp run test:scripts` fails on a listed picture that neither
the README nor a page in `docs/` uses.

## The built-in lists

The README's Built in table and the lists in [Built in](built-in.md) come from the engine running
in the daemon's page, which needs the installed character files, so they cannot be read in CI.
[`scripts/readme/builtin.ts`](../scripts/readme/builtin.ts) writes both (`vp run readme:builtin`),
and `vp run test:exh` fails when they no longer match the catalog.
