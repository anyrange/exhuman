---
'@anyrange/exhuman': minor
---

`exh` starts faster: it no longer loads every command to print help or send one. An edit always finishes when the client that sent it disconnects. In error output, `details.issues` is now a list of `{path, message}` objects, and the failed step of `exh run` is named in the hint.
