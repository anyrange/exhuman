# CLI

```text
exh [--session NAME] [--json] <command> [positional] [--option value] [key=value ...]
exh <command> --help     exh describe [command] [--search text]     exh guide [topic]
```

- Output is JSON when piped or with `--json` (`--compact` for one line), and readable text on a
  terminal. Errors are `{"error":{"code","message","hint"}}`, with exit code 2 for bad input or an
  unknown command and 1 otherwise.
- Edits return `{changed, revision, diff}` and are one undo step each (`exh undo`, `exh redo`).
- `--session NAME` or `EXH_SESSION` picks the session (default `default`). The daemon starts with
  the first command and stops after 20 idle minutes. Sessions resume exactly after a restart.
- `exh run steps.json` (or `-` for stdin) runs a JSON array of `{"command","input"}` as one atomic
  step. A batch containing `render` or `render.sheet` reports each PNG’s path and metadata.
  Set `out` in the step’s input to choose where the daemon writes the PNG.
- `exh guide` prints the agent guide: workflow, conventions and the command map. `exh describe`
  lists every command; `exh describe <command>` prints its arguments, JSON schemas and examples.

The commands, their arguments and their output come from one spec per command in
[`apps/server/src/commands/`](../apps/server/src/commands). The daemon's HTTP API is in
[`apps/server/API.md`](../apps/server/API.md). Environment variables: [Install](install.md#where-things-live).
