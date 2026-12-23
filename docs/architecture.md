# How it works

```
exh CLI ─┬─ HTTP 127.0.0.1:5880/v1/run ─┐            ┌─ page server (loopback) ── the built engine page and ~/.exhuman/assets
exh mcp ─┘  (bearer token)              ├─ daemon ───┤
web UI ───── WebSocket /v1/rpc ─────────┘            └─ headless Chrome (ANGLE/Metal) ── one page per session,
             (cookie; ExhRpcs contract)                                                   running packages/engine
```

| Path | What it is |
| --- | --- |
| [`apps/server`](../apps/server) | `exh` CLI, daemon, MCP server ([API](../apps/server/API.md)) |
| [`apps/web`](../apps/web) | The web UI (React, Effect atoms), served by the daemon at `/` |
| [`packages/engine`](../packages/engine) | The character engine, run headless in the daemon's page |
| [`packages/setup`](../packages/setup) | Package catalog, the installer behind `exh setup`, converters and the asset routes |
| [`packages/contracts`](../packages/contracts) | Command contracts, errors, events and the `ExhRpcs` contract (Effect Schema) |
| [`bench`](../bench) | Benchmarks ([results](../bench/RESULTS.md)) |
| [`scripts`](../scripts) | Golden checks, source checks, licence and asset audits, the built-in lists generator |

- **One contract per command** ([`packages/contracts/src/commands/`](../packages/contracts/src/commands)): its
  input and output as Effect Schemas, a summary and examples. CLI flags and `--help`, `exh describe`,
  MCP tools and HTTP and RPC validation all come from it. Its implementation is in the engine
  page, in the daemon ([`apps/server/src/commands/`](../apps/server/src/commands)), or in both.
- **The daemon** ([services](internals/effect-services.md)) serves the built
  engine page and the installed character files to one Chrome with a browser context per session. The
  npm package ships that page; in a checkout the daemon builds it when the engine's sources changed. Commands on
  a session run one at a time. A crashed page reports `page_crashed` and reopens from its journal;
  the daemon stays up. The CLI and MCP talk HTTP with a bearer token. The web UI talks Effect RPC
  over the `/v1/rpc` WebSocket with a cookie.
- **The engine page** ([`packages/engine/src/host/`](../packages/engine/src/host)) has no user
  interface. Effect services own the document, the solver, the stage, hair, wardrobe, motion,
  rendering and exports. The daemon calls the page over Effect RPC on a loopback
  WebSocket with a one-time token; pictures and files travel as bytes. The commands that change the
  character are in [`src/commands/`](../packages/engine/src/commands). The page pins the clock and random seeds, so renders repeat exactly.
- **Agents inside** ([`apps/server/src/agents/`](../apps/server/src/agents)) run over
  [Nest](https://github.com/anyrange/nest), which starts the coding agents of this computer and keeps their
  conversations. It is loaded on first use. Their tools are those of `exh mcp`, bound to one session and
  answered in the daemon. A recreation is a Nest job: a list of named steps that goes on after a restart.
- **History** keeps each distinct state once per session. Undo, redo and snapshot restore give the
  full state back to the engine and verify it. Under `$EXH_HOME/sessions/<name>/`, `session.json`
  holds the current state reference, the undo and redo stacks, and named snapshots. Its references
  are SHA-256 filenames in `objects/`, which also holds command details and inputs. Back up the
  whole session directory while the session is parked.
- Each edit writes its new objects before atomically replacing the index. Reopening verifies the
  referenced objects. Older, single-file parked sessions migrate on their next successful save.
  Each save removes up to 16 unreachable objects left by trimmed history, discarded redo steps,
  deleted snapshots or an interrupted save. Closing with `--forget true` removes the directory.

## Features

| Area | Available | Not available (answers `unavailable`) |
| --- | --- | --- |
| Body | Presets, measurements with pins, fitted targets, regional detail, measurement report | Athletic muscle definition (library content) |
| Face | Shape sliders, anatomy rows, expressions, gaze, eyes, skin tone and finish, makeup layers | |
| Hair | Epic grooms and procedural cuts, colour and roots, groom settings, beards, brows, lashes | Photo hair generation, strand brushes |
| Clothing | Looks, garments and accessories, dye, fabrics, fit values, settling of loose clothes | |
| Pose | Pose presets, joints, hand and foot poses, the clips Idle, wave, lookAround and walk, [clips made from poses](animation.md) | Dance and Sitting clips |
| Scene | Light moods and controls, backdrop, named views, crops and explicit cameras | |
| Output | PNG renders and contact sheets, GLB, game GLB with levels of detail, OBJ, CSV, texture maps, animated GLB, assembly ZIP, projects | |
| Sessions | Named sessions, undo and redo, snapshots and diffs, atomic step files, web UI | |

Hand-drawn tools (sculpt markers, texture painting, 2D pattern editing) are interactive. Their
results live in the state, so `state.set` can still write them.

## Known limits

- **Clothes settle only when asked.** Garments follow the body and the pose through their fit values.
  `clothing.settle` lets the loose ones fall: a solver in a worker of the page
  ([`settle.ts`](../packages/engine/src/clothing/settle.ts)) drapes them over the body and the clothes
  beneath, and the folds are saved with the garment. After a change of the body, pose or fabric the
  folds follow, and `clothing.list` calls them `Outdated` until the next settling. Tight clothes
  have nothing to settle.
- **Dragging a body slider shows a preview.** Every step solves the body exactly, but the clothes and
  hair only move along with it, in a smaller picture. Half a second after the last step, or as soon as
  anything else needs the character, they are fitted exactly. The result is the same as without a drag.
  Garments sewn from a pattern (the knife-pleated skirt) are fitted at every step, which takes about a
  second.
- **Made clips are posed, not captured.** Only Idle (45 s) is recorded motion. The other clips are
  curves between a few poses: good for gestures and a calm walk, not for running, jumping or fights.

## Performance

Numbers from `vp run bench` on an Apple M4 (Metal), 2026-12-23. [bench/RESULTS.md](../bench/RESULTS.md)
has every table, what each number includes and how to run it again.

| Operation | p50 |
| --- | ---: |
| Cold `exh session.open` (no daemon → ready session) | 2.7 s |
| `session.open` with the daemon warm / resume a parked session | 2.0 s / 2.6 s |
| Reads (`state.get`, `body.params`, `body.measure`) | 1–4 ms |
| `body.set` / `face.set` / `hair.set` / `clothing.add` | 270–340 ms |
| `render` 768×1024 / 2048×2048 PNG | 56 / 186 ms |
| `export glb` (2048 textures) / `--resolution 1024` | 1.8 / 1.0 s |
| Same cheap command over HTTP / MCP / a fresh CLI process | 0.9 / 1.4 / 50 ms |
