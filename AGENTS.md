# Working on exhuman

exhuman is a 3D human character editor for agents: the `exh` CLI, its daemon, an MCP server and a
web UI drive a headless character engine. The engine is a fork of Humanoit (see [NOTICE](NOTICE)).
The architecture is in [docs/architecture.md](docs/architecture.md), the daemon API in
[`apps/server/API.md`](apps/server/API.md), and the user docs in [`docs/`](docs/README.md).

## Repository map

| Path | What it is | Rules |
| --- | --- | --- |
| [`apps/server`](apps/server) | `exh` CLI, daemon, MCP server, command specs | TypeScript, run by Node type stripping |
| [`apps/web`](apps/web) | Web UI served by the daemon at `/` (`exh ui`) | React, Effect atoms; see [web UI](docs/internals/web-ui.md) and its [README](apps/web/README.md) |
| [`packages/engine`](packages/engine) | The character engine from Humanoit, run headless in the daemon's page | Upstream code: surgical hooks only |
| [`packages/setup`](packages/setup) | Package catalog, verified downloads, asset middlewares, from Humanoit | Upstream code: surgical hooks only |
| [`packages/contracts`](packages/contracts) | Schemas shared by the daemon, the engine host and the web UI | Effect |
| [`bench`](bench) | Benchmarks and [results](bench/RESULTS.md) | |
| [`scripts`](scripts) | Golden harness, equivalence checker, licence and asset audits, `dev-env` | |
| [`skills/exhuman`](skills/exhuman) | The agent skill shipped to users | |
| [`install.sh`](install.sh) | The one-line installer: clone or update, install dependencies, link `exh` | POSIX `sh`, no `sudo`; never runs `exh setup` or accepts terms; `shellcheck` clean |
| [`docs`](docs) | User docs ([index](docs/README.md)) and the pictures in `docs/images/` | `docs/built-in.md` and the README's Built in table are generated |
| [`docs/internals`](docs/internals) | Conventions: [Effect services](docs/internals/effect-services.md), [web UI](docs/internals/web-ui.md) | |

## Never commit Epic-derived files

The character (body, head, rig, materials, grooms, motion) comes from Epic Games' MetaHuman and
Unreal Engine content under the Unreal Engine EULA. Users install it on their own machine with
`exh setup` after accepting the printed terms.

- Nothing installed by `exh setup`, and nothing made from it, enters Git, a build, a test fixture
  or a commit message: no renders, screenshots of the character, GLBs or other exports, project
  files (`.exhuman`, `.humanoit`), goldens, converted tables or embedded data.
- The one exception: the pictures of the README and `docs/` in [`docs/images/`](docs/images), at
  most 12 reviewed WebP renders and screenshots. Each is listed by name in `.gitignore` and by name
  and SHA-256 in [`scripts/audit/readme-images.txt`](scripts/audit/readme-images.txt); the asset
  audit fails on any other file there, on changed bytes and on a listed file that is missing, and
  `vp run test:scripts` fails on a listed picture that neither the README nor a page in `docs/`
  uses. To add or replace one, look at it at full size (no debug overlays, error banners, personal
  paths or tokens), then update both lists in the same commit. Nothing else made from the assets
  qualifies.
- Goldens live in `~/.exhuman/goldens/<gpu-renderer-key>/`, test outputs in the OS temp folder or
  your own `EXH_HOME`, never in the checkout. Use synthetic fixtures for tests.
- Never add an MCP or HTTP path that accepts publisher terms on the user's behalf.
- The same applies to any other restricted input (models, weights, textures, datasets). If
  redistribution is prohibited or unclear, keep it out and flag it. New packages go through
  [the package catalog](packages/setup/package-catalog.mjs) with publisher, terms, revision, source,
  byte count and SHA-256, reuse [the verified downloader](packages/setup/package-download.mjs), and
  get a row in [LICENSES.md](LICENSES.md).
- Keep [LICENSE](LICENSE) (both copyright lines, unchanged permission text), [NOTICE](NOTICE),
  the third-party notices and the asset pins and digests intact.

`vp run assets:audit` rejects known private files and patterns (including `.exh-home/`, `goldens/`,
`renders/`, `exports/`, `.exhuman` files and unlisted images in `docs/images/`), but always review
the rights of new inputs yourself.

## Commands

The workspace uses [Vite+](https://viteplus.dev) 1.11 (`vp`) with pnpm; Node comes from
[`.node-version`](.node-version). There are no root `package.json` scripts: built-ins are `vp`
commands, everything else is a task in [`vite.config.ts`](vite.config.ts), run with
`vp run <task> [args]` (arguments pass straight through, no `--`).

| Command | What it does |
| --- | --- |
| `vp install` | Install the workspace (`--frozen-lockfile` in CI) |
| `vp check` / `vp check --fix` | Oxfmt formatting, Oxlint (type-aware) over the exhuman code |
| `vp run typecheck` | `tsc` in every package |
| `vp run test` | All unit tests; engine tests use the assets when installed |
| `vp run test:scripts` | Tests of the golden comparison, the GPU lock, the equivalence checker, the installer's checks, and the links and pictures of the README and `docs/` |
| `vp run test:public` | Everything that runs without assets (what CI runs) |
| `vp run test:exh` | CLI, daemon, MCP and web UI end to end; skips without assets or Chrome |
| `vp run test:ui` | Only the web UI browser smoke test |
| `vp run build` | Build the engine and the web UI |
| `vp run bench` | Benchmarks (`--quick` for a short run) |
| `vp run golden:capture` / `golden:check` | Capture or compare goldens (renders, GLBs, state) |
| `vp run check:equivalence --commit <ref>` | Prove a move or reformat changed no code (`--mode port` for typing batches) |
| `vp run port:status` / `check:specifiers` | Engine port: `@ts-nocheck` files per batch (`--check` fails if the count rises); every relative specifier names a file |
| `vp run licenses:check` / `licenses:generate` | Check or regenerate the shipped dependency notices |
| `vp run assets:audit` | Asset audit of the source and both builds (engine, web UI); `--source-only` skips the builds |
| `vp run assets:snapshot` | Audit, then write a copy of the source without Git history to `output/source-*` for review |
| `vp run readme:builtin` | Rewrite `docs/built-in.md` and the README's Built in table from `exh catalog.list` (needs the assets and a daemon; `--check` compares) |
| `vp run dev:env` | Write this checkout's `EXH_HOME` and assets folder to `.exh-home/env` |
| `vp run exh <command>` | Run the CLI from the checkout |

Package-level scripts (`vp run --filter <package> <script>`) cover the rest, for example
`vp run --filter @exhuman/engine dev` for the browser editor.

## Isolate your checkout

Every checkout and worktree gets its own state, so daemons never collide:

```sh
vp run dev:env            # writes .exh-home/env (ignored by Git)
source .exh-home/env      # EXH_HOME=<checkout>/.exh-home, EXH_ASSETS_DIR=~/.exhuman/assets
```

With a non-default `EXH_HOME` the daemon and its Vite server take free ports (recorded in
`$EXH_HOME/daemon.json`); only `~/.exhuman` uses 5880 and 5890. `EXH_PORT` and `EXH_VITE_PORT`
pin them. The daemon only reads `EXH_ASSETS_DIR`; `exh setup` installs into it, so with the
environment above it would change the assets every checkout shares. Only stop daemons you started
(`exh daemon.stop` with your `EXH_HOME`).

Golden runs, `test:exh` and the benchmark ignore your `EXH_HOME`: each starts a daemon of its own in
a home of its own, so it tests the code as it is now and not a daemon from before your edit. They
take turns through a lock in `~/.exhuman/locks`, because there is one GPU.

## The three gates

Run these before every commit, in order:

1. **`vp check`** and **`vp run typecheck`**: formatting, lint and types.
2. **`vp run test:public`** (and `vp run test` when you have the assets). With assets, the engine
   tests in [`known-failures.json`](packages/engine/test/support/known-failures.json) are known
   failures. The run fails on any other failure and on a listed test that passes, so remove tests
   from the list when you fix them and never add one. Engine tests that read
   the assets must be detectable (their imports reach `src/epic/tables.ts`, or the file has a
   `// @needs-assets` line), so the suite stays green without them.
3. **`vp run assets:audit --source-only`** (plus `vp run licenses:check` when dependencies or
   notices change). For packaging changes, build and run `vp run assets:audit` to check the outputs.

Changes to the engine, the page hook or rendering also need **`vp run golden:check`** against your
goldens, and `vp run test:exh` for daemon, MCP or web UI changes. On the GPU that captured them,
goldens must match exactly; `--against <gpu-key>` compares with another GPU's within a tolerance.
Capture from a clean tree (`golden:capture` refuses a dirty one), and state in the commit message
when goldens had to be re-captured and why.

Commits that only move, reformat or add types need **`vp run check:equivalence --commit <ref>`**.
Without `--commit` it compares your working tree with `--base`, `EXH_EQUIV_BASE` or the merge base
with `origin/main`, which only passes while the whole branch is mechanical. It is not a gate for
commits that change behaviour. See [its README](scripts/equivalence/README.md). Engine typing
batches use **`vp run check:equivalence --mode port`** (against the phase-1a tree) and
**`vp run port:status --check`**; see [the port README](scripts/port/README.md).

## Commits

[Conventional commits](https://www.conventionalcommits.org): `feat`, `fix`, `refactor`, `test`,
`docs`, `build`, `ci`, `style`, `perf`, `chore`, with a scope where it helps
(`fix(setup): ...`, `feat(server): ...`). One logical change per commit; moves, reformatting and
behaviour changes go in separate commits so `check:equivalence` can verify the mechanical ones. The
body says why.

## Engine and upstream code

- `packages/engine` and `packages/setup` are Humanoit's code. Prefer small hooks (like
  [`src/automation/headless.ts`](packages/engine/src/automation/headless.ts) or
  [`src/platform/clock.ts`](packages/engine/src/platform/clock.ts)) over edits. Never reformat the
  upstream style by hand: `packages/setup` and the engine's JavaScript, tests and public files are
  excluded from `vp fmt`, and the whole engine from `vp lint`.
- The engine port ([plan](scripts/port/README.md)): the 592 kept engine sources are TypeScript,
  formatted, and start with `// @ts-nocheck -- phase-1 untyped; remove when typed (batch Bxx)`. A
  typing batch removes that line from its own files and adds types only: never an expression,
  statement, binding, default, import or export. `vp run check:equivalence --mode port` is the
  judge; a real bug gets a `// TODO(port): ...` note, not a fix.
- Engine tests stay on `node:test` (see below); run them with `vp run --filter @exhuman/engine test`.
  They run from `packages/engine`, and many paths in them are relative to it.

## Commands and the engine page

- **One spec per command.** Add or change commands in [`apps/server/src/commands/`](apps/server/src/commands):
  a zod input/output schema, a summary, examples and either `page` (runs in the engine page with
  `window.exhuman`) or `run` (runs in the daemon). CLI flags, help, `exh describe`, MCP tools and HTTP
  validation follow automatically. Set `mcp: true` only for commands common enough to be direct MCP
  tools; the rest stay reachable through `invoke`. Page functions are serialized with
  `Function.prototype.toString`, so they must not reference anything outside their body.
- **Drive the editor, not the UI.** Call the functions the panels call (`ctx.edit`, the modules on
  `window.exhuman.modules`) and wait on real ready signals, never on sleeps or clicks: `h.idle()` when
  the next edit may run, `h.settled()` when the picture must be final (renders, exports). Background
  work that only changes the picture gets a flag that `settled()` waits for, so edits stay fast.
  Report features that cannot run headlessly as `unavailable` errors.
- **Deterministic renders.** Under `?qa` the page hook pins the surface clock and the eye-motion
  seed, waits for hair to settle and holds the eyes at rest while rendering. Keep new time- or
  random-dependent effects behind the same hooks.

## TypeScript

- **Erasable syntax only** (Node type stripping, no build step for the server): no enums,
  namespaces, parameter properties or `import =`. Import local files with their `.ts` extension.
- The strict base [`tsconfig.base.json`](tsconfig.base.json) applies to `apps/`, `bench/` and
  `packages/contracts`, including `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`.
  Write `prop?: T | undefined` when callers pass `undefined`.
- Prefer narrowing over `as` and `!`. A non-null assertion needs a reason a reader can check
  nearby; a lint or type suppression needs a comment saying why.
- Small modules with named exports, data-first functions and plain objects. Validate at the edges
  (zod in command specs, Effect Schema in contracts) and trust types inside.
- New server services follow [Effect services](docs/internals/effect-services.md); web UI code
  follows [web UI](docs/internals/web-ui.md).

## Tests

- **Engine** (`packages/engine/test`): `node:test`, run by
  [`test/support/run.mjs`](packages/engine/test/support/run.mjs). They stay on `node:test`, not
  Vitest: moving the 338 files is not mechanical (104 `t.after` calls in 74 files, 42 `t.mock` in
  20, subtests, `t.diagnostic`, `t.signal`, `t.plan` and 26 `skip` options), and it would put a
  second runner's semantics under upstream tests. Use `skipWithoutAssets` from
  `test/support/assets.mjs` for a single asset-dependent test.
- **Apps** (`apps/server/test`, tests next to the code in `apps/web/src`): Vitest through `vp test`
  (`import {describe, it, expect} from 'vite-plus/test'`). Unit tests must not need assets, Chrome
  or a daemon. End-to-end tests go in `apps/server/test/integration/`, use their own `EXH_HOME`,
  skip cleanly without assets or Chrome, and write outputs outside the checkout.
