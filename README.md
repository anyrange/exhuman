<p align="center">
  <img src="docs/images/banner.webp" width="880" alt="Four exhuman characters standing side by side on a dark stage, each with its own body, skin tone, hairstyle and outfit, next to the exhuman wordmark">
</p>

exhuman is a 3D human character editor that agents run from a terminal.

The `exh` CLI, an MCP server and a web UI drive the same headless engine. An agent can shape a
MetaHuman-style body and face, groom hair, dress, pose and light a character, render it, and export
rigged GLBs. Every edit can be undone, and sessions have names and snapshots. A person can open the
same session in a browser and watch or edit.

<p align="center">
  <img src="docs/images/ui-dark.webp" width="880" alt="The exhuman web UI in dark mode: the Clothing section lists seven worn garments with their pictures and the garment library as pictures; the viewport shows a character in a knit sweater, plaid skirt, tights, boots and a beanie; the activity feed lists five edits made from the CLI">
</p>

## Install

With Node.js 24 and Chrome installed, run `npm install -g @anyrange/exhuman` or use the source installer below.

```sh
curl -fsSL https://raw.githubusercontent.com/anyrange/exhuman/main/install.sh | sh
exh setup                 # prints the publisher terms; downloads nothing yet
exh setup --accept-terms  # a person runs this after reading them
exh doctor
```

`exh setup` downloads the character files from the publishers' servers and converts them on your
machine. They come from Epic Games' MetaHuman and Unreal Engine content under the **Unreal Engine
EULA**; setup prints those terms and downloads nothing until a person accepts them, and no MCP tool
or HTTP route can accept them. Requirements and other ways to install: [docs/install.md](docs/install.md).

## Set up your agent

Paste this to your agent:

```text
Set up exhuman, a headless 3D human character editor for agents
(https://github.com/anyrange/exhuman):
1. Install it:
   curl -fsSL https://raw.githubusercontent.com/anyrange/exhuman/main/install.sh | sh
2. Add the skill: copy ~/.local/share/exhuman/skills/exhuman into your
   skills folder. Check that "exhuman" is listed.
3. Connect it: use the exh CLI, or add the MCP server "exhuman" with the
   command: exh mcp --session my-character
   Replace my-character with a unique name.
4. Check it: exh doctor
   If it reports missing character files, ask me to run `exh setup` and
   accept the publisher terms myself. Never accept them for me.
5. Learn it from the tool: exh guide, exh search <plain words>, exh describe <command>.
```

## Your first character

Each step below is a few `exh` commands; the web UI shows the same session as it changes.

<table>
<tr>
<td width="50%" valign="top">
<a href="docs/images/first-01-body.webp"><img src="docs/images/first-01-body.webp" width="100%" alt="The web UI's Body section with Masculine/Feminine, Height, Waist and Hip pinned, next to the neutral body after the edit"></a>
<br><b>01 · Shape the body</b>
<p><code>session.open --preset neutral</code>, then <code>body.set masculine-feminine=1.2 waist=70 hip=100 --pin height</code>. Every value you set becomes a pinned target.</p>
</td>
<td width="50%" valign="top">
<a href="docs/images/first-02-face.webp"><img src="docs/images/first-02-face.webp" width="100%" alt="The web UI's Hair section with Bob Straight selected and the face view of the character with a dark brown bob"></a>
<br><b>02 · Sculpt the face and groom the hair</b>
<p><code>face.set noseLength=-15 jawWidth=-25</code>, <code>skin.set --tone 6</code> and <code>eyes.preset 4</code>, then <code>hair.set Hair_M_BobStraight --color '#3b2417'</code>.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/images/first-03-clothing.webp"><img src="docs/images/first-03-clothing.webp" width="100%" alt="The web UI's Clothing section with eight worn garments and the six outfits as pictures, and the character in a plaid shirt, slip dress, tights, boots and a beanie"></a>
<br><b>03 · Dress it</b>
<p><code>clothing.look plum</code> replaces the outfit. <code>clothing.add beanie --color '#6d2f3a'</code> adds and dyes one piece.</p>
</td>
<td width="50%" valign="top">
<a href="docs/images/first-04-pose.webp"><img src="docs/images/first-04-pose.webp" width="100%" alt="The web UI's Scene section with the Sienna mood, and the dressed character mid-stride on a sand-coloured backdrop in a three-quarter view"></a>
<br><b>04 · Pose, light and export</b>
<p><code>pose.set stride</code> and <code>scene.light sand</code>, then <code>render.sheet</code>, <code>export glb</code> and <code>session.save hero.exhuman</code>.</p>
</td>
</tr>
</table>

All six steps, with every command and where each edit lives in the web UI:
[docs/first-character.md](docs/first-character.md).

`render.sheet` puts five labelled views of the character in one picture:

<p align="center">
  <img src="docs/images/sheet.webp" width="880" alt="Contact sheet from render.sheet with five labelled views of the finished character: front, three-quarter, left, back and a face close-up">
</p>

### Up close

<p align="center">
  <img src="docs/images/closeups.webp" width="880" alt="Three close-ups: brown eyes with lashes and skin pores on a deep skin tone; washed denim cargo jeans with eyelets, a ring and stitching; canvas high-top sneakers under frayed denim hems">
</p>

### One character, restyled

One session in two looks: `clothing.look heather` with a ginger bob, then `clothing.look midnight`
with the Short Casual groom and the Carbon light, between `snapshot.create` and `snapshot.restore`.

<p align="center">
  <img src="docs/images/restyle.webp" width="660" alt="The same character twice: on the left in a grey knit sweater, plaid skirt, black tights, boots, beanie and a ginger bob; on the right in a black lace top, wide cargo jeans with a studded belt and short dark hair">
</p>

## Built in

<!-- builtin-summary:start · generated by `vp run readme:builtin` from `exh catalog.list`; edit the script, not this -->
| What | Count | For example (CLI id) |
| --- | ---: | --- |
| Starting characters | 2 | Petite (starter body + outfit) `asian`, Neutral MetaHuman body `neutral` |
| Hairstyles | 19 | Bob Straight `Hair_M_BobStraight`, Short Casual `Hair_S_Casual`, `silk`, … |
| Complete outfits | 6 | `heather`, `plum`, `washed`, `bias`, … |
| Garments | 64 | Sand crop top `sandTop`, Sand track shorts `sandShorts`, Foldover sweater `sweater`, … |
| Fabrics | 11 | `wool`, `woven`, `jersey`, `denim`, … |
| Body poses | 11 | Studio `study`, `relaxed`, A-pose `a`, T-pose `t`, … |
| Hand and foot poses | 12 | `open`, `fist`, `pinch`, … |
| Expressions | 16 | `neutral`, `smile`, `laugh`, `surprise`, … |
| Skin tones and finishes | 16 and 7 | `Natural`, `Soft matte`, `Dewy`, … |
| Eye presets and lash styles | 12 and 8 | Natural `default`, Long Curl `LongCurl`, Long Slight Curl `LongSlightCurl`, … |
| Light moods | 6 | `nocturne`, `daylight`, Sienna `sand`, Carbon `graphite`, `softbox`, `even` |
| Export formats | 9 | `glb` `game` `obj` `animation` `csv` `maps` `faceMaps` `assembly` `project` |
<!-- builtin-summary:end -->

All names and CLI ids: [docs/built-in.md](docs/built-in.md).

## Save and export

```sh
exh --session hero session.save hero.exhuman   # editable project; reopen with session.open --path
exh --session hero export glb --out hero.glb   # rigged GLB in the current pose
exh --session hero export game --bones godot --lod 1,0.5 --out hero.glb   # Godot, Unreal, Unity
exh --session hero export csv --out hero.csv   # every body measurement
exh --session hero render.sheet --out sheet.png
```

Renders and exports that contain the character stay under the **Unreal Engine EULA**. All formats:
[docs/export.md](docs/export.md). For Godot, Unreal and Unity: [docs/game-engines.md](docs/game-engines.md).

## Use it

**CLI.** `exh [--session NAME] <command> [args]`. Output is JSON when piped, edits are one undo
step each, and `exh run steps.json` runs several commands as one step. [docs/cli.md](docs/cli.md)

**MCP.** `exh mcp --session NAME` is a stdio MCP server with four tools: run a script, call any
command, read the guide, and see the status. Renders come back inline. [docs/mcp.md](docs/mcp.md)

**Web UI.** `exh ui --session NAME` opens the session in a browser. Edits from the CLI, MCP and the
UI show up everywhere at once. [docs/web-ui.md](docs/web-ui.md)

**Agents inside.** `exh recreate portrait.jpg,front.jpg` has your own Claude Code or Codex recreate an
adult part by part, judged by a second agent. Also in the web UI. [docs/agents.md](docs/agents.md)

## Documentation

[Install](docs/install.md) · [First character](docs/first-character.md) · [Built in](docs/built-in.md) · [Export](docs/export.md) · [CLI](docs/cli.md) · [MCP](docs/mcp.md) · [Web UI](docs/web-ui.md) · [Agents](docs/agents.md) · [How it works](docs/architecture.md) · [Development](docs/development.md)

[All docs](docs/README.md) has the full list.

## Credits and licences

exhuman is a fork of [Humanoit](https://github.com/azakhary/humanoit).

Humanoit's code and documentation, and exhuman's additions, use the [MIT License](LICENSE); keep
both copyright lines and the permission notice in copies or substantial portions. [NOTICE](NOTICE)
records the fork.

[Third-party components and assets](LICENSES.md) have their own terms. The MetaHuman-derived
character files that `exh setup` downloads, and every render or export made from them (the pictures
in this README included), are governed by Epic Games' terms (Unreal Engine EULA).
