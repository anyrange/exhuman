---
name: exhuman
description: Create, edit, render and export realistic 3D human characters (MetaHuman-style body, face, hair, clothing, pose) headlessly with the exhuman `exh` CLI or its MCP server. Use when asked to design a character, change body measurements, hairstyle, outfit or pose, render views of a character, or export a rigged GLB.
---

# exhuman

`exh` runs a 3D character editor headlessly. Every command edits, inspects,
renders or exports one named session; a daemon keeps the editor warm. Use the MCP
tools (`exh mcp`) when they are connected, otherwise the CLI. Both share sessions.

## Start

1. `exh doctor` — must report ok. If assets are missing, **stop and ask the person**
   to run `exh setup` themselves: it shows Epic Games / Unreal Engine terms that
   only they can accept (`exh setup --accept-terms`). Never accept for them.
2. Pick a unique session name for your task and use it on every call:
   `exh --session hero session.open --preset asian` (Petite) or `--preset neutral`,
   or `--path file.exhuman` to continue a saved project.
3. Read `exh guide` once (also the MCP server instructions). `exh describe <command>`
   gives exact arguments and JSON schemas; `exh catalog.list <kind>` gives valid ids.

## Work loop

- Inspect: `body.params`, `face.params`, `hair.params`, `look.params` (skin, eyes, lips, makeup),
  `scene.params`, `clothing.list`, `state.get <path>`.
  Ask for one part where you can: `face.params shape`, `look.params skin`, `body.params --group Arms`.
- Before exploring alternatives: `snapshot.create <name>`.
- Pick clothes by the `about` text in `catalog.list garments`, not by name: `sweater` is a crop top.
- Edit with typed commands: `body.set waist=64 --pin height`, `hair.set Hair_S_Casual --color '#7b4731'`,
  `clothing.add hoodie --color '#3d5a80'`, `clothing.dye`, `pose.set contrapposto`, `face.expression smile`,
  `hands.set --polish '#b3123a'`.
  Each returns `{changed, diff, revision}` and is one undo step.
- Look: `render.sheet` (front, three-quarter, left, back, face) or `render --view face`.
  Open the PNG and judge it; numbers alone do not show whether the character looks right.
- Wrong turn: `undo`, or `snapshot.restore <name>` (exact).
- Matching a picture: `render.compare reference.png front` (also `left`, `back`, `face`). Read `bands`
  for which height is too wide or narrow, change that measurement, compare again.
- Splitting one character with other agents: same `--session`, own `--as NAME` (MCP: `agent`). `undo`
  then takes back only your steps. Do not use `session.reset` or `snapshot.restore` while others work.
- Several dependent edits: `exh run steps.json` (atomic; rolls back on any failure).
- Deliver: `session.save --path out.exhuman`, `export glb --out out.glb`.
- For a game engine: `export game --bones godot|ue5|mixamo --lod 1,0.5,0.25 --out hero.glb`. Check
  `game.valid` and `game.problems` in the result, and `deviation` per level. Skin under clothes is left
  out; add `--full-body` when the game changes clothes.

## Speed (measured, see bench/RESULTS.md)

- Keep one session per character and keep working in it: opening a session loads the
  editor (~2.7 s warm, ~3.6 s with no daemon). Edits then cost 20–400 ms, reads a few ms.
- In loops prefer MCP tools (or HTTP) over spawning `exh`: a CLI call adds ~0.17 s of
  process start per command; MCP adds a few ms.
- Renders are cheap on a GPU (768×1024 ≈ 60 ms, 2048² ≈ 160 ms, sheet ≈ 0.2 s): render
  small to check, large only to deliver. Without a GPU (SwiftShader) renders take seconds.
- `exh run` batches are for atomicity, not speed: the editor's work per edit dominates.
  Do not put `render` inside a batch from the CLI (its result inlines the PNG).
- `undo`/`snapshot.restore` take ~0.4 s (a full editor restore). `export glb` takes 2–5 s
  and ~60 MB; `--resolution 1024` roughly halves both.

## Rules

- Errors are `{error: {code, message, hint}}`. Follow the hint. `invalid_input` lists
  valid keys/ranges; `unavailable` means the feature cannot run here — do not retry.
- Body lengths and circumferences are centimetres; colours are `#RRGGBB`.
- Exports and renders of the character are derived from Epic's MetaHuman content.
  Relay the `notices` returned by `export` to the person.
- Close sessions you no longer need: `session.close` (add `--forget` to delete them).
- The person can watch and edit the same session in a browser: suggest
  `exh ui --session <name>`. Their edits appear in `history` (client `web.<tab>`) and change
  the state under you, so re-read values (`*.params`, `state.get`) before relative edits.
