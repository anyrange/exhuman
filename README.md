<p align="center">
  <img src="apps/web/public/favicon.svg" width="72" height="72" alt="The exhuman mark: a figure drawn as one looping ribbon, arms and legs spread in an X">
</p>

<p align="center">
  <img src="docs/images/banner.webp" width="880" alt="Four exhuman characters standing side by side on a dark stage, each with its own body, skin tone, hairstyle and outfit, next to the exhuman wordmark">
</p>

<p align="center">
  <b>Realistic 3D humans that an agent can build, dress, pose, render and export from a terminal.</b>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4c5566?style=flat-square" alt="License: MIT"></a>
  <a href=".node-version"><img src="https://img.shields.io/badge/node-24-4c5566?style=flat-square" alt="Node.js 24"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%C2%B7%20Linux-4c5566?style=flat-square" alt="Platform: macOS and Linux">
  <img src="https://img.shields.io/badge/exports-GLB%20%C2%B7%20OBJ%20%C2%B7%20CSV-4c5566?style=flat-square" alt="Exports: GLB, OBJ and CSV">
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#your-first-character">Your first character</a> ·
  <a href="#built-in">Built in</a> ·
  <a href="#use-it">CLI, MCP and web UI</a> ·
  <a href="apps/server/API.md">API</a> ·
  <a href="#credits-and-licences">Credits</a>
</p>

exhuman is a character editor without a window. The `exh` CLI, an MCP server and a web UI all
drive the same headless engine, so an agent can shape a MetaHuman-style body and face, groom hair,
dress, pose and light a character, look at renders of it, and export rigged GLBs, with exact undo,
snapshots and named sessions. A person can open the same session in a browser and watch or step in.

<p align="center">
  <img src="docs/images/ui-dark.webp" width="880" alt="The exhuman web UI in dark mode: the Clothing section lists six worn garments, outfits and a garment library; the viewport shows a dressed character in a plaid shirt and slip dress; the activity feed lists four edits made from the CLI">
</p>

## Install

You need **Node.js 24** (the version in [`.node-version`](.node-version); 22.18 or later works),
[Vite+](https://viteplus.dev) (`vp`), **Google Chrome** and about **800 MB** of disk for the
character files. macOS on Apple silicon (Metal) is the main platform; Linux works with a GPU or with
SwiftShader.

```sh
git clone https://github.com/gagrstan/exhuman && cd exhuman
vp install
ln -s "$PWD/apps/server/bin/exh.mjs" ~/.local/bin/exh   # or: alias exh="node $PWD/apps/server/bin/exh.mjs"
exh setup                 # prints the publisher terms; downloads nothing yet
exh setup --accept-terms  # a person runs this after reading them
exh doctor
```

`exh setup` downloads the character files from the publishers' own servers and converts them on
your machine into `~/.exhuman/assets` (about two minutes). The body, head, rig, materials, grooms
and motion come from Epic Games' MetaHuman and Unreal Engine content under the **Unreal Engine
EULA**. Setup prints those terms and downloads nothing until a person accepts them
(`--accept-terms`, or typing `yes`); no MCP tool or HTTP route can accept them. `exh setup --check`
reports what is installed, and `--optional` adds the optional add-ons (MediaPipe landmarks, the
BodyParts3D skull, a lip relief scan).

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

## Your first character

Six steps from a neutral body to an exported, rigged character. Every command below runs as
printed, in an empty folder, and made the picture next to it. Each step also says where the same
edit lives in the web UI (`exh ui --session hero`), so you can follow along in a browser.

<table>
<tr>
<td width="300"><img src="docs/images/step-body.webp" width="300" alt="The neutral body before and after the body edit: the second figure is more feminine, with a narrower waist and fuller hips, at the same height"></td>
<td>

**1. Body.** Open a session and set measurements. Every value you set becomes a pinned target the
solver keeps; `--pin height` holds the height while the rest changes.

```sh
exh --session hero session.open --preset neutral
exh --session hero render front --width 720 --height 960 --out before.png
exh --session hero body.set masculine-feminine=1.2 waist=70 hip=100 --pin height
exh --session hero render front --width 720 --height 960 --out body.png
```

Web UI: **Body**. Masculine/Feminine is under Global, Waist and Hip under Lower Torso; the pin next
to a value pins it, and **Clear pins** releases them all.

</td>
</tr>
<tr>
<td><img src="docs/images/step-face.webp" width="300" alt="Front close-up of the character's face after the edits: a shorter nose, a narrower jaw, higher cheekbones, warm skin with a soft matte finish and blue-grey eyes"></td>
<td>

**2. Face and skin.** Shape sliders run from −100 to 100. Tones, finishes and eye presets are
listed under [Built in](#built-in).

```sh
exh --session hero face.set noseLength=-15 jawWidth=-25 cheekbone=30 eyeSize=10
exh --session hero skin.set --tone 6 --finish 'Soft matte'
exh --session hero eyes.preset 4
exh --session hero render face --width 720 --height 960 --out face.png
```

Web UI: **Face** for the shape sliders, grouped by feature; **Skin** for the tone swatches, the
finish and the eye presets.

</td>
</tr>
<tr>
<td><img src="docs/images/step-hair.webp" width="300" alt="Three-quarter view of the head with a dark brown, chin-length straight bob and darker eyebrows"></td>
<td>

**3. Hair.** Epic's studio grooms or procedural cuts, with any colour; brows and lashes too.

```sh
exh --session hero hair.set Hair_M_BobStraight --color '#3b2417'
exh --session hero brows.set --color '#2a1a12' --density 80
exh --session hero render face-three-quarter --width 720 --height 960 --out hair.png
```

Web UI: **Hair**, with Style, Color, Brows and Lashes.

</td>
</tr>
<tr>
<td><img src="docs/images/step-outfit.webp" width="300" alt="Full-body three-quarter view of the character in a complete outfit: a plaid flannel shirt worn off the shoulders over a black lace slip dress, sheer tights, buckled boots, glasses, a choker and a burgundy beanie"></td>
<td>

**4. Clothing.** A look replaces the whole outfit; `clothing.add` adds one garment, shoe or
accessory on top and can dye it.

```sh
exh --session hero clothing.look plum
exh --session hero clothing.add beanie --color '#6d2f3a'
exh --session hero render three-quarter --width 720 --height 960 --out outfit.png
```

Web UI: **Clothing**. Outfits replace everything worn; the Library adds single pieces; each row
under Wearing opens to dye, fit, hide or remove it.

</td>
</tr>
<tr>
<td><img src="docs/images/step-pose.webp" width="300" alt="The dressed character mid-stride on a warm sand-coloured backdrop, lit from the side"></td>
<td>

**5. Pose and light.**

```sh
exh --session hero pose.set stride
exh --session hero scene.light sand lightAngle=35
exh --session hero render three-quarter --width 720 --height 960 --out pose.png
```

Web UI: **Pose** (Body pose, Hands, Feet, Joints, Animation) and **Scene** (Mood, lights,
Backdrop).

</td>
</tr>
</table>

**6. Render and export.** A contact sheet shows the whole character in one picture; the exports
go where `--out` says.

```sh
exh --session hero render.sheet --out sheet.png
exh --session hero export glb --out hero.glb
exh --session hero export csv --out hero.csv
exh --session hero session.save hero.exhuman
```

Web UI: **Export** in the top bar picks a format and downloads the file; the Snapshots tab under
the viewport keeps named states.

<p align="center">
  <img src="docs/images/sheet.webp" width="880" alt="Contact sheet from render.sheet with five labelled views of the finished character: front, three-quarter, left, back and a face close-up">
</p>

`hero.glb` is a rigged GLB in the current pose (Y-up, metres, clothing and baked hair included),
`hero.csv` holds every body measurement, and `hero.exhuman` is the editable project. Open it again
as a new session with:

```sh
exh --session copy session.open --path hero.exhuman
```

### Up close

<p align="center">
  <img src="docs/images/closeups.webp" width="880" alt="Three close-ups: brown eyes with lashes and skin pores on a deep skin tone; washed denim cargo jeans with eyelets, a ring and stitching; canvas high-top sneakers under frayed denim hems">
</p>

### One character, restyled

Snapshots make it cheap to try a look and come back. Here one session wears two of them:
`clothing.look heather` with a ginger bob, then `clothing.look midnight` with the Short Casual groom
and the Carbon light, between `snapshot.create` and `snapshot.restore`.

<p align="center">
  <img src="docs/images/restyle.webp" width="660" alt="The same character twice: on the left in a grey knit sweater, plaid skirt, black tights, boots, beanie and a ginger bob; on the right in a black lace top, wide cargo jeans with a studded belt and short dark hair">
</p>

## Built in

What a fresh install offers, as `exh catalog.list <kind>` reports it. The names are those of the
web UI; the ids in code are what the CLI and MCP take.

<!-- builtin:start · generated by `vp run readme:builtin` from `exh catalog.list`; edit the script, not this -->
| What | Built in (CLI id) |
| --- | --- |
| Starting characters | Petite (starter body + outfit) `asian`, Neutral MetaHuman body `neutral` |
| Hairstyles | 2 studio grooms: Bob Straight `Hair_M_BobStraight`, Short Casual `Hair_S_Casual`. 7 procedural cuts: `silk`, `bob`, `waves`, Curls `coils`, Ponytail `tail`, `braid`, `cascade` |
| Complete outfits | 6 looks: `heather`, `plum`, `washed`, `bias`, `tour`, `midnight` |
| Garments | 36: 9 tops, 7 bottoms, 2 dresses, 4 shoes, 14 accessories (listed below) |
| Fabrics | 11: `wool` `woven` `jersey` `denim` `satin` `velvet` `leather` `lace` `rib` `hosiery` `silk` |
| Body poses | 11: Studio `study`, `relaxed`, A-pose `a`, T-pose `t`, `contrapposto`, `stride`, `squat`, `reach`, Petite · Reference `asianReference`, Petite · Fitted `asianFitted`, `kawaii` |
| Hand and foot poses | 6 hand poses: `open` `fist` `pinch` `point` `hold` `fan`; 6 foot poses: `splayed` `toesUp` `curled` `tiptoe` `pointed` `ballet` |
| Animation | 1 clip: `Idle` (45 s) |
| Expressions | 9: `neutral`, `smile`, `laugh`, `surprise`, Furrow `browFurrow`, Question `browQuery`, `concern`, `blink`, Show teeth `teeth` |
| Skin | 16 tones (`0` light to `15` deep, or any `#hex`); 7 finishes: Natural, Soft matte, Dewy, Oily, After exercise, Freckled, Weathered; 3 maps: `procedural`, Soft Porcelain `porcelain`, Soft Porcelain · Gray bumps `porcelain-gray` |
| Eyes and lashes | 12 eye presets (`1` to `12`, or any colour); 8 lash styles: Natural `default`, Long Curl `LongCurl`, Long Slight Curl `LongSlightCurl`, Long Thick Curl `LongThickCurl`, Short Fine `ShortFine`, Short Sparse `ShortSparse`, Short Thin `ShortThin`, `none` |
| Light moods | 5: `nocturne`, `daylight`, Sienna `sand`, Carbon `graphite`, `softbox` |
| Camera | 7 angles (`--angle`): `front` `threeQuarter` `left` `right` `back` `top` `bottom`; 11 crops (`--crop`): `full` `far` `head` `eyes` `mouth` `torso` `hips` `handPair` `hands` `legs` `feet` |
| Exports | 8: `glb` `obj` `animation` `csv` `maps` `faceMaps` `assembly` `project` |

<details>
<summary>All 36 garments, grouped as in the web UI's Clothing library</summary>

| Group | Garments (CLI id) |
| --- | --- |
| Tops | Sand crop top `sandTop`, Foldover sweater `sweater`, Slouch knit `knitCrew`, Plum flannel `checkShirt`, Washed hoodie `hoodie`, Black long sleeve `longTee`, Mesh long sleeve `meshTop`, Tour tee `tourTee`, Floral tie top `laceTie` |
| Bottoms | Sand track shorts `sandShorts`, Knife-pleated skirt `pleats`, Sheer tights `tights`, Heather plaid skirt `plaidMini`, Ink plaid skirt `plaidInk`, Denim cutoffs `cutoff`, Cargo jeans `cargo` |
| Dresses | Lace slip dress `slipDress`, Handkerchief dress `plaidDress` |
| Shoes | Lace-up boots `boots`, Double-buckle boots `buckles`, Harness boots `strider`, Canvas high-tops `highTops` |
| Accessories | Satin garter `garter`, Ribbed beanie `beanie`, Black frames `glasses`, Loop choker `choker`, Velvet choker `velvetBand`, Drop pendant `pendant`, Cross chains `crossChain`, Lock necklace `lockChain`, Chain belt `hipChain`, Eyelet belt `eyeletBelt`, Diamond anklet `diamondCuff`, Rail anklet `railCuff`, Four-band stack `silverStack`, Silver band `silverRing` |

</details>
<!-- builtin:end -->

The lists come from the engine running in the daemon's page, which needs the installed character
files, so they cannot be read in CI. [`scripts/readme/builtin.ts`](scripts/readme/builtin.ts)
writes this section (`vp run readme:builtin`), and `vp run test:exh` fails when it no longer matches
the catalog.

## Save and export

| Command | Writes | Notes |
| --- | --- | --- |
| `exh session.save hero.exhuman` | Editable project (`.exhuman`, a ZIP) | Reopen with `session.open --path hero.exhuman`; same as `export project` |
| `exh export glb` | Rigged GLB in the current pose | Clothing and baked hair; Y-up, metres; `--resolution` sets texture size (default 2048) |
| `exh export obj` | Surface model (OBJ) | |
| `exh export animation` | Animation GLB | Needs a rig built in the editor's Pose → Rig step; answers `unavailable` headlessly |
| `exh export csv` | Measurements CSV | Every body measurement, face distances and the survey report |
| `exh export maps` | Material texture ZIP | `--resolution` applies |
| `exh export faceMaps` | Face texture ZIP | |
| `exh export assembly` | ZIP with the GLB, project, measurements, a preview and Creator records | `--resolution` applies |
| `exh render`, `exh render.sheet` | PNG | Any size, named views or an explicit camera; MCP returns the image inline |

Without `--out`, files go to `~/.exhuman/exports/<session>/` and `~/.exhuman/renders/<session>/`.
Every export that contains the character (renders, GLBs, maps, projects) is made from Epic Games'
MetaHuman and Unreal Engine content and stays under the **Unreal Engine EULA**; `export` returns the
relevant licence notices in its `notices` field. Check those terms before you publish or share one.

## Use it

### CLI

```text
exh [--session NAME] [--json] <command> [positional] [--option value] [key=value ...]
exh <command> --help     exh describe [command] [--search text]     exh guide [topic]
```

- Output is JSON when piped or with `--json` (`--compact` for one line), and readable text on a
  terminal. Errors are `{"error":{"code","message","hint"}}`, with exit code 2 for bad input or an
  unknown command and 1 otherwise.
- Edits return `{changed, revision, diff}` and are one undo step each (`exh undo`, `exh redo`).
- `--session NAME` or `EXH_SESSION` picks the session (default `default`). The daemon starts with the
  first command and stops after 20 idle minutes; sessions resume exactly after a restart.
- `exh run steps.json` (or `-` for stdin) runs a JSON array of `{"command","input"}` as one atomic step.

### MCP

`exh mcp [--session NAME]` is a stdio MCP server. Its tools come from the same command specs as the
CLI: direct tools for the common commands (`session_open`, `body_set`, `hair_set`, `clothing_add`,
`pose_set`, `render`, `render_sheet`, `export`, `undo`, `snapshot_restore`, …) plus `describe` and
`invoke` for the rest. `render` and `render_sheet` return the PNG inline with its path.

```json
{"mcpServers": {"exhuman": {"command": "exh", "args": ["mcp", "--session", "my-character"]}}}
```

### Web UI

`exh ui --session hero` starts the daemon if needed, builds the UI on first use and opens it at the
daemon's own address (`http://127.0.0.1:5880/` for the default home). The link carries a one-time
code that the page trades for a same-origin cookie; `--no-open` prints the link instead.

The UI edits the same live session as the CLI and MCP, so changes from any side show up everywhere
at once. A rail of seven sections (Body, Face, Skin, Hair, Clothing, Pose, Scene) opens an inspector
each; the viewport is rendered by the daemon and orbits; the dock under it shows the activity of
every client, the undo history and snapshots; **Export** saves files; and ⌘K opens a palette that
builds a form for any command. It follows the system's light or dark theme, and the top bar
switches between them.

<p align="center">
  <img src="docs/images/ui-light.webp" width="880" alt="The exhuman web UI in light mode: the Body section shows 28 measurements with four pinned, including height, waist and hip; the viewport shows the dressed character on a sand backdrop; the activity feed lists body, face, hair and light edits from the CLI">
</p>

## How it works

```
exh CLI ─┬─ HTTP 127.0.0.1:5880/v1/run ─┐            ┌─ Vite (backend mode, in-process) ── serves ~/.exhuman/assets
exh mcp ─┘  (bearer token)              ├─ daemon ───┤
web UI ───── WebSocket /v1/rpc ─────────┘            └─ headless Chrome (ANGLE/Metal) ── one page per session,
             (cookie; ExhRpcs contract)                                                   running packages/engine
```

| Path | What it is |
| --- | --- |
| [`apps/server`](apps/server) | `exh` CLI, daemon, MCP server and the command specs ([API](apps/server/API.md)) |
| [`apps/web`](apps/web) | The web UI (React, Effect atoms), served by the daemon at `/` |
| [`packages/engine`](packages/engine) | The character engine, run headless in the daemon's page |
| [`packages/setup`](packages/setup) | Package catalog, verified downloads and the asset middlewares |
| [`packages/contracts`](packages/contracts) | Shared schemas and the `ExhRpcs` contract (Effect) |
| [`bench`](bench) | Benchmarks ([results](bench/RESULTS.md)) |
| [`scripts`](scripts) | Golden checks, equivalence checker, licence and asset audits, README generator |

- **One spec per command** ([`apps/server/src/commands/`](apps/server/src/commands)): a zod input
  and output schema and an implementation. CLI flags and `--help`, `exh describe`, MCP tools and
  HTTP and RPC validation all come from it.
- **The daemon** ([`apps/server/src/daemon/`](apps/server/src/daemon)) runs the engine through
  Vite's dev server in backend mode and one Chrome with a browser context per session. Commands on a
  session run one at a time. A crashed page reports `page_crashed` and reopens from its journal; the
  daemon stays up. The CLI and MCP talk HTTP with a bearer token; the web UI talks Effect RPC over the
  `/v1/rpc` WebSocket with a cookie.
- **The engine hook** ([`packages/engine/src/automation/headless.ts`](packages/engine/src/automation/headless.ts))
  exposes `window.exhuman`: commands call the functions the editor's panels call and wait on the
  editor's own ready signals, never on clicks or sleeps. Under `?qa` it pins the clock and random
  seeds, so renders repeat exactly.
- **Exact history**: every edit journals the full state before and after (about 20 KB of JSON).
  Undo, redo and snapshot restore hand a stored state back to the editor and verify it. Sessions live
  in `~/.exhuman/sessions/<name>/`.

Environment: `EXH_HOME` (state root, default `~/.exhuman`), `EXH_ASSETS_DIR` (default
`$EXH_HOME/assets`), `EXH_SESSION`, `EXH_PORT` and `EXH_VITE_PORT` (5880 and 5890 for the default
home, free ports otherwise), `EXH_GPU` (`metal` by default on macOS, `gl`, `swiftshader`,
`default`), `EXH_CHROME_CHANNEL`, `EXH_CHROME_PATH`, `EXH_CHROME_ARGS`, `EXH_SESSION_IDLE`,
`EXH_DAEMON_IDLE`, `EXH_ALLOWED_ORIGINS`.

## Features

| Area | Available | Not available (answers `unavailable`) |
| --- | --- | --- |
| Body | Presets, measurements with pins, fitted targets, regional detail, measurement report | Athletic muscle definition (library content) |
| Face | Shape sliders, anatomy rows, expressions, gaze, eyes, skin tone and finish, makeup layers | |
| Hair | Epic grooms and procedural cuts, colour and roots, groom settings, brows, lashes | Photo hair generation, strand brushes |
| Clothing | Looks, garments and accessories, dye, fabrics, fit values | Cloth settling and baking |
| Pose | Pose presets, joints, hand and foot poses, the installed clip (Idle) | Dance and Sitting clips |
| Scene | Light moods and controls, backdrop, named views, crops and explicit cameras | |
| Output | PNG renders and contact sheets, GLB, OBJ, CSV, texture maps, assembly ZIP, projects | Animation GLB (needs the interactive rig step) |
| Sessions | Named sessions, undo and redo, snapshots and diffs, atomic step files, web UI | |

Hand-drawn tools (sculpt markers, texture painting, 2D pattern editing) are interactive by nature.
Their results live in the state, so `state.set` can still write them.

### What is not good yet

- **Cloth does not settle.** Garments follow the body and the pose through their fit values, but
  the cloth simulation that drapes and bakes them is unavailable headlessly, so loose pieces can
  look stiff in strong poses.
- **Body slider drags are slow.** Each body change re-solves the body against every pinned target
  (about 0.3–0.4 s per `body.set`, more in a drag in the web UI), so dragging a slider updates in
  steps rather than smoothly.
- **One animation clip.** Only Idle (45 s) is installed; animation export needs a rig built in the
  interactive editor.

## Performance

Preliminary numbers from `vp run bench` on an Apple M4 (Metal). [bench/RESULTS.md](bench/RESULTS.md)
has every table, what each number includes and how to run it again.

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

The workspace uses [Vite+](https://viteplus.dev) with pnpm. `vp install`, `vp check` (format, lint,
type-aware lint), `vp test` and `vp build` are built in; the rest are tasks in
[`vite.config.ts`](vite.config.ts):

```sh
vp check                 # Oxfmt + Oxlint over the exhuman code
vp run typecheck         # tsc over every package
vp run test:public       # everything that runs without the character files (what CI runs)
vp run test              # all unit tests, with the character files when installed
vp run test:exh          # the real CLI, daemon, MCP and web UI end to end (skips without the files or Chrome)
vp run golden:check      # renders, GLBs and state against your local goldens
vp run readme:builtin    # rewrite the Built in section from `exh catalog.list`
vp run licenses:check && vp run assets:audit --source-only
```

`vp run dev:env && source .exh-home/env` gives a checkout its own `EXH_HOME` and free ports, so
several checkouts can run daemons side by side. [AGENTS.md](AGENTS.md) has the rules, above all
about keeping the character files, and anything rendered from them, out of Git. The pictures in
this README are the one reviewed exception: they are listed by name and digest, and the asset audit
rejects any other image.

## Credits and licences

exhuman is a fork of **[Humanoit](https://github.com/azakhary/humanoit)**, created and maintained
by **Avetis Zakharyan**, forked at commit `8930d80`. The character engine in
[`packages/engine`](packages/engine) and the setup code in [`packages/setup`](packages/setup) are
his work. Humanoit's code and documentation, and exhuman's additions, use the
[MIT License](LICENSE); keep both copyright lines and the permission notice in copies or substantial
portions. [NOTICE](NOTICE) records the fork.

[Third-party components and assets](LICENSES.md) have their own terms. The MetaHuman-derived
character files that `exh setup` downloads, and every render or export made from them (the pictures
in this README included), are governed by Epic Games' terms (Unreal Engine EULA).

The Effect service conventions in [docs/internals](docs/internals) are adapted from
[t3code](https://github.com/pingdotgg/t3code) (MIT).
