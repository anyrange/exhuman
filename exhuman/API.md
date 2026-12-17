# exhuman daemon API (v1)

The `exh` CLI and `exh mcp` both talk to one local daemon over loopback HTTP.
A web client (session browser, live preview) can use the same API. This page
is the contract; `exhuman/src/daemon/server.ts` is the implementation.

## Finding and starting the daemon

- The daemon writes `~/.exhuman/daemon.json` (`$EXH_HOME/daemon.json`, mode 0600):

  ```json
  {"pid": 90509, "port": 5880, "token": "…64 hex…", "url": "http://127.0.0.1:5880", "api": 1, "startedAt": "…", "home": "/Users/me/.exhuman"}
  ```

- Any `exh` command starts it if it is not running (`exh daemon status` is a cheap
  way). It listens on `127.0.0.1:5880` (`EXH_PORT`), or a random port if 5880 is
  taken — always read `url` from `daemon.json`.
- It stops after 20 idle minutes (`EXH_DAEMON_IDLE` seconds) or on
  `POST /v1/shutdown` / `exh daemon stop`. Sessions survive restarts (they are
  parked on disk and resume on first use).

## Security

- Every route except `GET /v1/health` needs the token: `Authorization: Bearer <token>`,
  or `?token=<token>` (for `EventSource` and `<img src>`, which cannot set headers).
- Only loopback `Host` headers are accepted (DNS-rebinding guard).
- Requests carrying an `Origin` header are rejected unless the origin is listed in
  `EXH_ALLOWED_ORIGINS` (comma-separated, set in the daemon's environment, e.g.
  `EXH_ALLOWED_ORIGINS=http://localhost:5173`). Allowed origins get CORS headers
  and `OPTIONS` preflight answers.
- A browser cannot read `daemon.json`. A web UI should get the token from its
  own local server process (which can read the file) or from the user.

## Errors

Non-2xx responses carry `{"error": {"code", "message", "hint"?, "details"?}}`.

| code | HTTP | meaning |
|---|---|---|
| invalid_input | 400 | input failed the command schema or the editor's validation |
| unauthorized | 401 | missing/wrong token, non-loopback host, origin not allowed |
| unknown_command, no_session, not_found | 404 | |
| session_exists, session_busy | 409 | |
| setup_required, terms_required | 412 | assets missing; publisher terms not accepted |
| unavailable | 501 | the feature cannot run here (e.g. cloth settling, animation export without a rig) |
| page_crashed | 410 | the session's editor page died; `session.open <name>` reopens it from its journal |
| engine_error | 422 | the editor failed in an unexpected way |
| internal, daemon_unreachable | 500, 503 | |

## Routes

### `GET /v1/health` (no auth)
`{"ok": true, "api": 1, "pid": 90509}`

### `GET /v1/commands`
Every command from the spec: `{commands: [{name, group, summary, description, scope, readOnly, positional, inputSchema, outputSchema}]}`.
Schemas are JSON Schema (draft 2020-12). Build forms from `inputSchema`.
`scope` is `session` (needs a session), `daemon` (sessions, daemon status) or
`local` (CLI-only: guide, describe, setup, doctor, daemon.logs — not runnable here).

### `POST /v1/run`
Run one command. Body:

```json
{"command": "body.set", "session": "hero", "input": {"values": {"waist": 64}, "pin": ["height"]}, "cwd": "/abs/dir", "includeImage": false}
```

- `session` defaults to `"default"`. `cwd` resolves relative `out`/`path` inputs
  (default: the daemon's working directory); prefer absolute paths from a web client.
- Response: `{"result": …}` — the command's output. Mutating session commands add
  `{changed: [paths], revision, diff: [{path, from, to}]}`.
- `render` / `render.sheet` return `{path, width, height, bytes, camera, …}`; with
  `"includeImage": true` the PNG is also inlined as `imageBase64`. Otherwise fetch
  it with `/v1/files`.
- Commands on one session run strictly one after another (queued); different
  sessions run in parallel.
- Batch: `{"command": "run", "session": "hero", "input": {"commands": [{"command": "hair.set", "input": {"style": "Hair_S_Casual"}}, …]}}`
  is atomic — one journal step, fully rolled back on any failure.

Common calls for a web UI:

| goal | command |
|---|---|
| open / create | `session.open` `{name, preset: "asian"\|"neutral", replace?}` or `{name, path}` |
| close | `session.close` `{name, forget?}` |
| current values | `body.params`, `face.params`, `clothing.list`, `state.get {path, depth}` |
| ids for pickers | `catalog.list {kind}` |
| history | `history`, `undo {steps}`, `redo {steps}` |
| snapshots | `snapshot.create {name}`, `snapshot.list`, `snapshot.restore {name}`, `snapshot.diff {name}` |
| preview | `render {view \| camera, width, height, transparent, background}` |
| files | `export {format, out?}`, `session.save {path}` |

### `GET /v1/sessions`
`{sessions: [{name, status, busy, queued, preset, characterName, revision, undo, redo, snapshots, stateHash, createdAt, lastUsed, openMs, source, savedPath}]}`.
`status` is `starting | ready | crashed | closed | parked`. Parked sessions are on
disk; any command resumes them (about 3–4 s).

### `GET /v1/sessions/:name`
Info for a live session (`no_session` if parked or unknown).

### `GET /v1/sessions/:name/state`
The full editor state JSON (~20 KB) of the session, resuming it if parked.
It is the same object that the journal stores; `stateHash` values are computed
over its canonical (key-sorted) JSON.

### `DELETE /v1/sessions/:name`
Close (park) a session. Use `session.close {forget: true}` through `/v1/run` to
delete its stored state too.

### `GET /v1/events` and `GET /v1/sessions/:name/events`
Server-Sent Events for all sessions or one. A `hello` event arrives first, then
one event per change; `: ping` comments every 15 s.

```
event: state.changed
data: {"type":"state.changed","session":"hero","revision":11,"at":"…","stateHash":"2f63ae80fa70e4a4","command":"hair.color","changed":["look.hairColor"]}
```

| event | extra fields |
|---|---|
| `session.opened` | `preset`, `recovered` |
| `session.recovered` | (state restored after a crash or park) |
| `session.closed` | |
| `session.crashed` | `reason` |
| `state.changed` | `command` (incl. `undo`/`redo`), `changed`, `stateHash` |
| `snapshot.created` | `name` |
| `render` | `path`, `view` |
| `export` | `path`, `format` |

A preview pane can re-run `render` when `state.changed` arrives (debounce it;
a 768×1024 render takes ~0.3–0.5 s on Apple silicon with Metal).

```js
const {url, token} = daemon // from daemon.json, via your local server
const events = new EventSource(`${url}/v1/sessions/hero/events?token=${token}`)
events.addEventListener('state.changed', async () => {
  const res = await fetch(`${url}/v1/run`, {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({command: 'render', session: 'hero', input: {view: 'front', width: 512, height: 683}}),
  })
  const {result} = await res.json()
  img.src = `${url}/v1/files?path=${encodeURIComponent(result.path)}&token=${token}`
})
```

### `GET /v1/files?path=<absolute path>`
Streams a file the daemon produced (renders, exports, saves) or anything under
`~/.exhuman/renders` and `~/.exhuman/exports`. Content types: png, glb, obj,
csv, zip, humanoit. Other paths are refused.

### `POST /v1/shutdown`
Parks all sessions and stops the daemon.

## Notes for clients

- Character renders and exports are derived from Epic Games' MetaHuman/Unreal
  Engine content. Export results carry the licence notice in `notices`; show it.
- `setup` (downloads under publisher terms) is deliberately not runnable over
  HTTP or MCP. The person must run `exh setup --accept-terms` themselves.
- The API is versioned by path (`/v1`) and `api` in `daemon.json`/health.
