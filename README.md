# exhuman

**Realistic 3D humans for agents.** `exh` is a headless CLI, MCP server and web UI
for a full character editor. Shape a MetaHuman-style body and face, groom hair,
dress, pose, render and export rigged GLBs, from a terminal or an agent, with exact
undo, snapshots and named sessions.

exhuman is a fork of [Humanoit](https://github.com/azakhary/humanoit) by Avetis
Zakharyan. The character engine (body solver, face, hair, clothing, rendering and
export) is his work and lives in [`packages/engine`](packages/engine). exhuman adds
the agent-facing layer in [`apps/`](apps). See [Credits](#credits).

```console
$ exh --session hero session.open --preset asian
$ exh --session hero body.set waist=62 hip=95 --pin height
$ exh --session hero hair.set Hair_M_BobStraight --color '#2b1a12'
$ exh --session hero clothing.add hoodie --color '#7a2e2e'
$ exh --session hero pose.set contrapposto
$ exh --session hero render.sheet --out hero.png
$ exh --session hero export glb --out hero.glb
```

## Install

You need **Node.js 24** (the version in [`.node-version`](.node-version); 22.18+
works), [Vite+](https://viteplus.dev) (`vp`), **Google Chrome**, and about
**800 MB** of disk for the character files. macOS on Apple silicon (Metal) is the
main platform. Linux works with a GPU or with SwiftShader.

```sh
git clone https://github.com/gagrstan/exhuman && cd exhuman
vp install                                  # pnpm workspace install (pnpm comes from packageManager)
ln -s "$PWD/apps/server/bin/exh.mjs" ~/.local/bin/exh   # or: alias exh="node $PWD/apps/server/bin/exh.mjs"
exh setup                                   # prints the publisher terms; downloads nothing yet
exh setup --accept-terms
exh doctor
```

`exh setup` downloads the character files from the publishers' own servers and
converts them locally into `~/.exhuman/assets` (about 2 minutes). The body, head,
rig, materials and grooms come from Epic Games' MetaHuman and Unreal Engine content
and are governed by the **Unreal Engine EULA**. Setup prints those terms and will not
download anything until you accept them (`--accept-terms`, or type `yes`). Nothing
downloaded or derived from them is ever written into this repository.
`exh setup --check` reports status without downloading. `--optional` also installs
the optional add-ons (MediaPipe landmarks, BodyParts3D skull, lip relief scan).

## Set up your agent

Paste this to your agent:

```text
Set up exhuman, a headless 3D human character editor for agents:
1. In the exhuman checkout run `vp install`, then `node apps/server/bin/exh.mjs doctor`
   (or `exh doctor` if exh is on PATH).
   If it reports missing assets, ask me to run `exh setup` and accept the
   publisher terms myself. Do not accept them for me.
2. Add the skill: copy skills/exhuman from the checkout into your skills folder.
3. Connect: either use the `exh` CLI, or add an MCP server named "exhuman"
   with the command `exh mcp --session <unique-name>`.
4. Read `exh guide` (it is also the MCP server's instructions).
```

## Quickstart

```sh
exh --session hero session.open --preset neutral   # starts the daemon on first use
exh --session hero body.set height=178 waist=70
exh --session hero render --view three-quarter --out hero.png
exh --session hero undo
exh --session hero session.save --path hero.exhuman
exh ui --session hero                              # watch and edit the same session in a browser
```

### CLI

```text
exh [--session NAME] [--json] <command> [positional] [--option value] [key=value ...]
exh <command> --help     exh describe [command] [--search text]     exh guide [topic]
```

- Output is JSON when piped or with `--json` (`--compact` for one line), and
  readable text on a terminal. Errors are `{"error":{"code","message","hint"}}`
  with exit code 2 for bad input or an unknown command, 1 otherwise.
- Mutating commands return `{changed, revision, diff}` and are one undo step.
- `--session NAME` or `EXH_SESSION` selects the session (default `default`).
- `exh run steps.json` (or `-` for stdin) runs a JSON array of
  `{"command","input"}` atomically.

### MCP

`exh mcp [--session NAME]` is a stdio MCP server. Its tools come from the same
command spec as the CLI: direct tools for the common commands (`session_open`,
`body_set`, `hair_set`, `clothing_add`, `pose_set`, `render`, `render_sheet`,
`export`, `undo`, `snapshot_restore`, …) plus `describe` and `invoke` for the rest.
`render` and `render_sheet` return the PNG inline and its path. MCP clients cannot
accept publisher terms: the person runs `exh setup`.

```json
{"mcpServers": {"exhuman": {"command": "exh", "args": ["mcp", "--session", "my-character"]}}}
```

### Web UI

`exh ui` starts the daemon if needed and opens the UI, a thin client of the same
daemon the CLI and MCP use. Each session is the single source of truth, so you can
watch an agent work and step in: characters, a daemon-rendered viewport, an
inspector for body, face, hair, clothing, pose and scene, a timeline of every
client's edits with undo history and snapshots, and a command palette (⌘K) that
builds a form for every command. `exh ui --no-open` prints the sign-in link instead.

`exh ui --next` opens the [new web UI](apps/web-next/README.md) on the same daemon and the same
sessions. It is still being built and will replace the current one.

## How it works

```
exh CLI ─┐                       ┌─ Vite (backend mode, in-process) ── packages/setup serves ~/.exhuman/assets
exh mcp ─┼─ HTTP 127.0.0.1:5880 ─┤
web UI  ─┘   (bearer token)      └─ headless Chrome (ANGLE/Metal) ── one page per session running
              daemon                                                 packages/engine + window.exhuman
```

| Path | What it is |
| --- | --- |
| [`apps/server`](apps/server) | `exh` CLI, daemon, MCP server and the command specs ([API](apps/server/API.md)) |
| [`apps/web`](apps/web) | Web UI (React), served by the daemon |
| [`apps/web-next`](apps/web-next) | The new web UI, served at `/next/` (`exh ui --next`) |
| [`packages/engine`](packages/engine) | The character engine, from Humanoit, run headless in the daemon's page |
| [`packages/setup`](packages/setup) | Package catalog, verified downloads and the asset middlewares, from Humanoit |
| [`packages/contracts`](packages/contracts) | Shared schemas (Effect) |
| [`bench`](bench) | Benchmarks ([results](bench/RESULTS.md)) |
| [`scripts`](scripts) | Golden checks, equivalence checker, licence and asset audits |

- **One command spec** ([`apps/server/src/commands/`](apps/server/src/commands)):
  each command is a zod input/output schema plus an implementation. CLI flags and
  `--help`, `exh describe`, MCP tools and HTTP validation all come from it.
- **Daemon** ([`apps/server/src/daemon/`](apps/server/src/daemon)): started by the
  first command and stopped after 20 idle minutes. It runs the engine through
  Vite's dev server in `backend` mode and one Chrome with a browser context per
  session. Commands on a session are serialized. A crashed page does not take down
  the daemon: the session reports `page_crashed` and reopens from its journal.
- **Engine hook** ([`packages/engine/src/automation/headless.js`](packages/engine/src/automation/headless.js)):
  `window.exhuman` wraps the editor context (edit, replace, restore, render, export,
  project I/O) and waits on the editor's own ready signals. Commands call the same
  functions the editor panels call, never UI clicks. Under `?qa` it also pins the
  preview clock and random seeds so renders are reproducible.
- **Exact history**: every mutation journals full before and after states (about
  20 KB of JSON). Undo, redo and snapshot restore hand a stored state to the
  editor's own restore path and verify the result. Sessions persist in
  `~/.exhuman/sessions/<name>/` and resume exactly after a daemon restart.

Environment: `EXH_HOME` (state root, default `~/.exhuman`), `EXH_ASSETS_DIR`
(default `$EXH_HOME/assets`), `EXH_SESSION`, `EXH_PORT` and `EXH_VITE_PORT` (5880
and 5890 for the default home, free ports otherwise), `EXH_GPU` (`metal` by default
on macOS, `gl`, `swiftshader`, `default`), `EXH_CHROME_CHANNEL`, `EXH_CHROME_PATH`,
`EXH_CHROME_ARGS`, `EXH_SESSION_IDLE`, `EXH_DAEMON_IDLE`, `EXH_ALLOWED_ORIGINS`.

## Features

| Area | Available | Not available (answers `unavailable`) |
| --- | --- | --- |
| Body | Presets, measurements with pins, fitted targets, regional detail, measurement report | Athletic muscle definition (library content) |
| Face | Face controls, expressions, eyes, skin tone and finish, makeup layers | |
| Hair | Hairstyles, Epic grooms, colour, groom settings, brows, lashes | Photo hair generation, strand brushes |
| Clothing | Garment presets, looks, dye, fabric, fit parameters, accessories | Cloth settling and baking |
| Pose | Pose presets, joints, hands, feet, the installed animation clips (Idle) | Dance and Sitting clips |
| Scene | Light moods, backdrop, named views and explicit cameras | |
| Output | PNG/JPEG/WebP renders, contact sheets, GLB, OBJ, CSV, maps, project files | Animation export (needs the interactive rig step) |
| Sessions | Named sessions, undo/redo, snapshots and diffs, atomic step files, web UI | |

Hand-drawn tools (sculpt markers, texture painting, 2D pattern editing) are
interactive by nature. Their results live in the state, so `state.set` can still
write them.

## Performance

Preliminary numbers from `vp run bench` on an Apple M4 (Metal). See
[bench/RESULTS.md](bench/RESULTS.md) for every table, what each number includes and
how to re-run it.

| Operation | p50 |
| --- | ---: |
| Cold `exh session.open` (no daemon → ready session) | 3.6 s |
| `session.open` with the daemon warm / resume a parked session | 2.7 s / 3.1 s |
| Reads (`state.get`, `body.params`, `body.measure`) | 1–6 ms |
| `body.set` / `face.set` / `hair.set` / `clothing.add` | 290–400 ms |
| `render` 768×1024 / 2048×2048 PNG | 59 / 161 ms |
| `export glb` (2048 textures) / `--resolution 1024` | 2.3 / 1.3 s |
| Same cheap command over HTTP / MCP / a fresh CLI process | 2.5 / 6.6 / 174 ms |

## Development

The workspace uses [Vite+](https://viteplus.dev) with pnpm. `vp install`,
`vp check` (format, lint, type-aware lint), `vp test` and `vp build` are built in;
the rest are tasks in [`vite.config.ts`](vite.config.ts):

```sh
vp check                 # Oxfmt + Oxlint over the exhuman code
vp run typecheck         # tsc over every package
vp run test:public       # everything that runs without the character assets
vp run test              # all unit tests, with the assets when installed
vp run test:exh          # real CLI + daemon + MCP + web UI end to end (skips without assets or Chrome)
vp run golden:check      # renders, GLBs and state against your local goldens
vp run licenses:check && vp run assets:audit --source-only
```

`vp run dev:env && source .exh-home/env` gives a checkout its own `EXH_HOME` and
free ports, so several checkouts can run daemons side by side. See
[AGENTS.md](AGENTS.md) for the rules, especially about keeping character assets
and anything rendered from them out of Git.

## Credits

exhuman is a fork of **[Humanoit](https://github.com/azakhary/humanoit)**, created
and maintained by **Avetis Zakharyan**, forked at commit `8930d80`. Humanoit's
code and documentation, and exhuman's additions, use the [MIT License](LICENSE).
Keep both copyright lines and the permission notice in copies or substantial
portions. [NOTICE](NOTICE) records the fork.

[Third-party components and assets](LICENSES.md) have their own terms. The
MetaHuman-derived character files that `exh setup` downloads, and renders or
exports made from them, are governed by Epic Games' terms (Unreal Engine EULA).

The Effect service conventions in [docs/internals](docs/internals) are adapted
from [t3code](https://github.com/pingdotgg/t3code) (MIT).
