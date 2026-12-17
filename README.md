# exhuman

**Realistic 3D humans for agents.** `exh` is a headless CLI and MCP server for the
[Humanoit](https://github.com/azakhary/humanoit) character editor: shape a
MetaHuman-style body and face, groom hair, dress, pose, render and export rigged
GLBs — from a terminal or an agent, with exact undo, snapshots and named sessions.

exhuman is a fork of **Humanoit by Avetis Zakharyan**. The editor, its body solver,
hair, clothing and export code are his work and run unchanged; exhuman adds the
agent-facing layer in [`exhuman/`](exhuman/) plus two small hooks
([`src/automation/headless.js`](src/automation/headless.js),
`installManaged()` in [`services/package-service.mjs`](services/package-service.mjs)).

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

Needs **Node.js 22.18+** (24 LTS recommended), **Google Chrome** and about
**800 MB** of disk for the character files. macOS (Apple silicon, Metal) is the
primary platform; Linux works with a GPU or SwiftShader.

```sh
git clone https://github.com/gagrstan/exhuman && cd exhuman
npm ci
npm link            # puts `exh` on your PATH (or run: node exhuman/bin/exh.mjs)
exh setup           # prints the publisher terms; nothing is downloaded yet
exh setup --accept-terms
exh doctor
```

`exh setup` downloads the character files from the publishers' own servers and
converts them locally into `~/.exhuman/assets` (about 2 minutes). The body, head,
rig, materials and grooms come from Epic Games' MetaHuman / Unreal Engine content
and are governed by the **Unreal Engine EULA**; setup prints those terms and will
not download until you accept them (`--accept-terms`, or type `yes`). Nothing
downloaded or derived from them is ever written into this repository.
`exh setup --check` reports status without downloading; `--optional` also installs
the optional add-ons (MediaPipe landmarks, BodyParts3D skull, lip relief scan).

## Set up your agent

Paste this to your agent:

```text
Set up exhuman, a headless 3D human character editor for agents:
1. In the exhuman checkout run `npm ci && npm link`, then `exh doctor`.
   If it reports missing assets, ask me to run `exh setup` and accept the
   publisher terms myself. Do not accept them for me.
2. Add the skill: copy skills/exhuman from the checkout into your skills folder.
3. Connect: either use the `exh` CLI, or add an MCP server named "exhuman"
   with the command `exh mcp --session <unique-name>`.
4. Read `exh guide` (it is also the MCP server's instructions).
```

## CLI

```text
exh [--session NAME] [--json] <command> [positional] [--option value] [key=value ...]
exh <command> --help     exh describe [command] [--search text]     exh guide [topic]
```

- Output is JSON when piped or with `--json` (`--compact` for one line), readable
  text on a terminal. Errors are `{"error":{"code","message","hint"}}` with exit
  code 2 for bad input / unknown command, 1 otherwise.
- Mutating commands return `{changed, revision, diff}` and are one undo step.
- `--session NAME` or `EXH_SESSION` selects the session (default `default`).
- `exh daemon status` is the same as `exh daemon.status`.
- `exh run steps.json` (or `-` for stdin) runs a JSON array of
  `{"command","input"}` atomically.

| group | commands |
|---|---|
| meta | `guide` `describe` `setup` `doctor` `ui` `daemon.status` `daemon.stop` `daemon.logs` |
| session | `session.open` `session.list` `session.info` `session.close` `session.reset` `session.save` |
| history | `undo` `redo` `history` `snapshot.create` `snapshot.list` `snapshot.restore` `snapshot.delete` `snapshot.diff` `run` |
| state | `state.get` `state.set` `catalog.list` |
| body | `body.params` `body.set` `body.pin` `body.unpin-all` `body.detail` `body.measure` |
| face | `face.params` `look.params` `face.set` `face.expression` `eyes.set` `eyes.preset` `skin.set` `makeup.set` |
| hair | `hair.params` `hair.set` `hair.color` `hair.groom` `brows.set` `lashes.set` |
| clothing | `clothing.list` `clothing.add` `clothing.look` `clothing.remove` `clothing.dye` `clothing.fit` `clothing.visible` |
| pose | `pose.set` `pose.joint` `pose.clear` `hands.set` `feet.set` `animation.play` `animation.stop` |
| scene | `scene.params` `scene.light` `scene.backdrop` |
| output | `render` `render.sheet` `export` (glb, obj, animation, csv, maps, faceMaps, assembly, project) |

## MCP

`exh mcp [--session NAME]` is a stdio MCP server (official SDK). Its tools are
generated from the same command spec as the CLI: 31 direct tools for the common
commands (`session_open`, `body_set`, `hair_set`, `clothing_add`, `pose_set`,
`render`, `render_sheet`, `export`, `undo`, `snapshot_restore`, …) plus `describe`
and `invoke` for the long tail. Every session tool takes an optional `session`.
`render` and `render_sheet` return the PNG inline (image content) and its path.
MCP clients cannot accept publisher terms; `setup` must be run by the person.

```json
{"mcpServers": {"exhuman": {"command": "exh", "args": ["mcp", "--session", "my-character"]}}}
```

## How it works

```
exh CLI ─┐                       ┌─ Vite (backend mode, in-process) ── services/* serve ~/.exhuman/assets
exh mcp ─┼─ HTTP 127.0.0.1:5880 ─┤
web UI  ─┘   (bearer token)      └─ headless Chrome (ANGLE/Metal) ── one page per session running the
              daemon (exhd)                                          unchanged editor + window.exhuman
```

- **One command spec** ([`exhuman/src/commands/`](exhuman/src/commands/)): each
  command is a zod input/output schema plus an implementation. CLI flags and
  `--help`, `exh describe`, MCP tools and daemon HTTP validation are all derived
  from it.
- **Daemon** ([`exhuman/src/daemon/`](exhuman/src/daemon/)): started by the first
  command, stops after 20 idle minutes. It runs the editor through Vite's dev
  server in `backend` mode (the same private-asset middlewares Companion users
  get) and one Chrome with a browser context per session. Commands on a session
  are serialized; a crashed page does not take down the daemon — the session
  reports `page_crashed` and reopens from its journal.
- **Editor hook** ([`src/automation/headless.js`](src/automation/headless.js)):
  `window.exhuman` wraps the editor context (`edit`, `replace`, `restore`, render,
  export, project I/O) and waits on the editor's real ready signals. Commands call
  the same functions the UI panels call, not UI clicks.
- **Exact history** ([`exhuman/src/journal.ts`](exhuman/src/journal.ts)): the editor
  state is ~20 KB of JSON, so every mutation journals full before/after states.
  Undo, redo and snapshot restore hand a stored state to the editor's own restore
  path and verify the result against the canonical JSON. Sessions are persisted
  to `~/.exhuman/sessions/<name>/` and resume exactly after a daemon restart.
- **Renders** use the editor's own photo path at the exact requested size, with
  named views (front, back, left, right, three-quarter, face, …) or an explicit
  camera. Export confirmation dialogs are bypassed; their licence notices are
  returned in `notices`.
- The daemon API (sessions, SSE events, commands, file downloads) is documented
  in [`exhuman/API.md`](exhuman/API.md) for web clients.

Environment: `EXH_HOME` (state root, default `~/.exhuman`), `EXH_SESSION`,
`EXH_PORT` (5880), `EXH_VITE_PORT` (5890), `EXH_GPU` (`metal` default on macOS,
`gl`, `swiftshader`, `default`), `EXH_CHROME_CHANNEL` / `EXH_CHROME_PATH` /
`EXH_CHROME_ARGS`, `EXH_SESSION_IDLE` (park after 1800 s), `EXH_DAEMON_IDLE`
(stop after 1200 s), `EXH_ALLOWED_ORIGINS` (web UI CORS).

## Performance

Preliminary numbers from `npm run bench` on an Apple M4 (Metal), merged quick runs
(small N; see [exhuman/bench/RESULTS.md](exhuman/bench/RESULTS.md) for every table,
what each number includes, and how to re-run):

| operation | p50 |
|---|---:|
| cold `exh session.open` (no daemon → ready session) | 3.6 s |
| `session.open` with the daemon warm / resume a parked session | 2.7 s / 3.1 s |
| reads (`state.get`, `body.params`, `body.measure`) | 1–6 ms |
| `body.set` / `face.set` / `hair.set` / `clothing.add` (editor re-solve) | 290–400 ms |
| `hair.color` / `clothing.dye` | 20–40 ms |
| `undo`, `redo`, `snapshot.restore` (editor's own restore path) | ~400 ms |
| `render` 768×1024 / 2048×2048 PNG | 59 / 161 ms |
| frame route 384×512 / 768×1024 JPEG (orbit) | 37 / 30 frames/s |
| `export glb` (2048 textures, ~60 MB) / `--resolution 1024` | 2.3 / 1.3 s |
| same cheap command: HTTP kept-alive / MCP / fresh CLI process | 2.5 / 6.6 / 174 ms |
| SwiftShader (no GPU) vs Metal: render 768×1024 | 80× slower |

Headline task (open default character, set height and waist, hairstyle + colour,
add and dye a garment, render, export GLB): exhuman CLI on a warm daemon 9.6 s in
7 one-line commands vs 10.0 s for an upstream-style Playwright script of 55 lines
(dev server already running) — both are dominated by the same editor work (page
load, solver, GLB export). The difference is in the loop: changing one measurement
and looking again takes 0.7 s over HTTP/MCP (0.9 s via CLI) on a live session vs
6.3 s to re-run the script.

## What is not exposed, and why

- **Companion pairing and the pairing MCP** (`mcp/server.mjs`, the in-editor
  "connect an assistant" flow) are not part of the exhuman flow: they need a
  visible browser tab and a pairing code. `exh setup` installs the same packages
  with the same verified downloaders, and `exh mcp` replaces the bridge. The
  upstream files are left in place for the browser editor.
- **Cloth settling and simulation** need Companion's native solver; `clothing.fit`
  edits fit parameters but results report "Fit unavailable" for settling.
- **Animation export** needs a rig built in the editor's Pose → Rig step, which is
  not exposed; `export animation` answers `unavailable`. Rigged GLB export works.
- **Hand-drawn tools** — sculpt markers, strand brushes, texture painting and
  2D pattern editing — are interactive by nature. Their results live in the
  state, so `state.set` can still write them.
- **humanoit.dev library content** (Athletic body for muscle definition, Soft
  Porcelain skins, extra hairstyles) is not installed by `exh setup`; commands that
  need it answer `unavailable`.
- The production web build is not used headlessly: grooms and the automation
  context are only enabled in the dev/backend build.

## Web UI

```sh
exh ui                    # start the daemon if needed, open the UI in your browser
exh ui --session hero     # straight into one character
exh ui --no-open          # print the sign-in link instead
```

The web UI is a thin client of the same daemon the CLI and MCP agents use, served
at the daemon's own origin (`http://127.0.0.1:5880`). Each session is the single
source of truth, so you can watch an agent work and step in:

- **Characters**: every session with its live state (ready, busy, parked,
  crashed); open one from a preset or a `.humanoit` file; save, reset, close.
  Links like `#/s/hero` open one directly.
- **Viewport**: rendered by the daemon. Drag to orbit, shift-drag to pan, scroll
  to zoom; draft frames while you drag and a full-resolution frame when you let
  go. Named views, a contact sheet, and an automatic refresh whenever anyone
  changes the character.
- **Inspector**: body (pins, fitted against target), face, skin and eyes, hair,
  clothing, pose, scene and export. A slider drag is one undo step.
- **Timeline**: the activity of every client (CLI and MCP calls are marked),
  the undo history with who did what, and snapshots you can compare and restore.
- **Commands (⌘K)**: every command as a form built from its schema; runs it,
  shows the JSON result, and copies the same call as a CLI line or an MCP call.

`exh ui` builds the UI on first use (or after an update) into `exhuman/web/dist`,
which is not committed. It signs the browser in with a one-time code in the URL
fragment that becomes an HttpOnly cookie; the daemon token never reaches the
browser (see [API.md](exhuman/API.md#web-ui-sign-in)). Development:
`npm run build:ui`; the sources are in [`exhuman/web`](exhuman/web).

## The browser editor

The upstream editor still runs as before: `npm run dev`, then open
[localhost:5848/editor](http://localhost:5848/editor) (it uses Companion for
setup). See the [editor guide](docs/editor.md) and the
[browser and MCP guide](docs/browser-and-mcp.md).

## Development

```sh
npm run typecheck        # tsc --noEmit over exhuman/ and exhuman/web (TypeScript 7, erasable syntax only)
npm run test:public      # upstream public tests + exhuman unit tests (no assets needed)
npm run test:exh         # real CLI + daemon + web UI end to end; skips without assets or Chrome
npm run test:ui          # just the web UI browser smoke test
npm run build:ui         # build the web UI (exhuman/web → exhuman/web/dist)
npm run licenses:check && npm run packages:audit -- --source-only
```

exhuman's TypeScript runs directly with Node's type stripping; there is no build
step for the CLI, daemon or MCP server. Only the web UI is bundled (Vite). See [AGENTS.md](AGENTS.md) for contribution rules, especially about keeping
restricted assets out of Git.

## License and credits

exhuman is a fork of [Humanoit](AUTHORS), created and maintained by **Avetis
Zakharyan**. Humanoit's original code, documentation and three Soft Porcelain v1
texture maps, and exhuman's additions, use the [MIT License](LICENSE); keep the
copyright and permission notices in copies or substantial portions.

[Third-party components and assets](LICENSES.md) have their own terms. The
MetaHuman-derived character files that `exh setup` downloads, and renders or
exports made from them, are governed by Epic Games' terms (Unreal Engine EULA).
