# CLI

```text
exh [--session NAME] [--as AGENT] [--json] <command> [positional] [--option value] [key=value ...]
```

| To find | Use |
| --- | --- |
| How to start | `exh guide` |
| The ids and ranges of one part | `exh guide clothing` (`exh guide --list` for the topics) |
| The call for plain words | `exh search leather jacket` |
| Every command, or the options of one | `exh describe`, `exh describe body.set` (`--full` for the JSON schemas) |
| Everything about a command | `exh body.set --help` |

The guide and the search need neither the daemon nor the character files.

- Output is JSON when piped, and readable text on a terminal. In a pipe, a list of five or more rows says once what
  most of them have in common: `controlsDefaults` holds the values that the rows of `controls` leave out. `--json`
  prints every value in every row, so use it in scripts that read the answer. `--compact` is the same on one line.
- Edits return `{changed, revision, diff}` and are one undo step each (`exh undo`, `exh redo`).
- `--session NAME` or `EXH_SESSION` picks the session (default `default`). The daemon starts with
  the first command and stops after 20 idle minutes. Sessions resume exactly after a restart.
- `exh run character.js` runs a [script](scripts.md): the wanted character in one file.
- `exh run steps.json` (or `-` for stdin) runs a JSON array of `{"command","input"}` as one atomic
  step. A batch containing `render` or `render.sheet` reports each PNG’s path and metadata.
  Set `out` in the step’s input to choose where the daemon writes the PNG.

## Errors

```sh
$ exh body.set height=1.78 wasit=64
{"error":{"code":"invalid_input","message":"body.set: …","fix":"exh body.set height=178 waist=64"}}
```

An error is one line. `message` names every mistake of the call and what is allowed. `fix` is the corrected call, and
is there only when it is certain; otherwise `hint` says where to look. The exit code is 2 for bad input or an unknown
command, and 1 for everything else.

## Several agents on one character

Agents can split one character, for example the face to one and the body and clothes to another. They
use the same session and each gives its own name:

```sh
exh -s hero --as face face.set noseWidth=-20
exh -s hero --as body body.set waist=62
exh -s hero --as face undo        # takes back the nose, keeps the waist
```

- Commands on a session run one at a time, so no edit is lost.
- `undo` and `redo` with a name (`--as`, `EXH_AGENT`, or the `agent` argument of an MCP tool) touch
  only that agent's steps. When someone else has changed the same values since, `undo` refuses and
  names their step.
- `history` lists every step with the agent that made it.
- `session.reset`, `snapshot.restore` and `undo` without a name change the whole character. Leave
  them to one agent.

## Matching a reference picture

`exh render.compare reference.png front` draws the character in the same frame as the picture and
returns both beside an overlay of their outlines. `overlap` says how much of the two outlines is
shared, and `bands` gives the width of each at 20 heights, so an agent can see which measurement is
off. The picture needs a plain background. `--area left,top,width,height` (fractions) picks one figure
out of a turnaround sheet.

`exh face.compare face.png turnaround.png` does it for a face: it finds the camera of each picture, draws the
character from there as it is, and answers with `off`, the mm that each feature is off per picture, and
`mean`, one number for all of it. Compare before and after an edit with the same pictures: an edit that raises
`mean` made the face less like the person. Colours are not measured. Nothing is changed.

The commands, their arguments and their output come from one spec per command in
[`apps/server/src/commands/`](../apps/server/src/commands). The daemon's HTTP API is in
[`apps/server/API.md`](../apps/server/API.md). Environment variables: [Install](install.md#where-things-live).
