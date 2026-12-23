---
'@anyrange/exhuman': minor
---

Less to read for agents. `exh mcp` lists four tools (`exh_run`, `exh_call`, `exh_guide`, `exh_status`) instead of 33; `--tools full` brings the old list back, and the old names keep working. `exh guide` is one screen with a topic for each part of a character. `exh search leather jacket` finds the call for plain words. `exh describe` prints short text, with `--full` for the JSON schemas.

Errors are one line, name every mistake of a call, and carry the corrected call as `fix` when it is certain, for example a height given in metres.

Answers in a pipe say once what most rows of a list share (`controlsDefaults`). Scripts that read lists should pass `--json`, which is unchanged.
