# exhuman daemon API (v1)

The `exh` CLI, `exh mcp` and the web UI (`exh ui`) all talk to one local daemon
over loopback HTTP. This page is the contract; `apps/server/src/daemon/server.ts` is
the implementation. The new web UI (`exh ui --next`) uses the [WebSocket](#get-v1rpc-websocket)
instead.

## Finding and starting the daemon

- The daemon writes `~/.exhuman/daemon.json` (`$EXH_HOME/daemon.json`, mode 0600):

  ```json
  {"pid": 90509, "port": 5880, "token": "…64 hex…", "url": "http://127.0.0.1:5880", "api": 1, "startedAt": "…", "home": "/Users/me/.exhuman"}
  ```

- Any `exh` command starts it if it is not running (`exh daemon status` is a cheap
  way). It listens on `127.0.0.1:5880` (`EXH_PORT`), or a random port if 5880 is
  taken — always read `url` from `daemon.json`.
- It stops after 20 idle minutes (`EXH_DAEMON_IDLE` seconds; an open event stream,
  such as a web UI tab, counts as activity) or on
  `POST /v1/shutdown` / `exh daemon stop`. Sessions survive restarts (they are
  parked on disk and resume on first use).

## Security

- Every route except `GET /v1/health` needs the token: `Authorization: Bearer <token>`,
  or `?token=<token>` (for `EventSource` and `<img src>`, which cannot set headers).
  The WebSocket is stricter; see [`GET /v1/rpc`](#get-v1rpc-websocket).
- Only loopback `Host` headers are accepted (DNS-rebinding guard).
- Requests carrying an `Origin` header are rejected unless the origin is listed in
  `EXH_ALLOWED_ORIGINS` (comma-separated, set in the daemon's environment, e.g.
  `EXH_ALLOWED_ORIGINS=http://localhost:5173`). Allowed origins get CORS headers
  and `OPTIONS` preflight answers.
- Requests whose `Origin` is the daemon's own origin (`http://127.0.0.1:<port>`,
  i.e. the bundled web UI) are always allowed.
- A browser cannot read `daemon.json`. The bundled web UI signs in with a cookie
  instead of the token (next section). Another web client should get the token
  from its own local server process (which can read the file) or from the user.

### Web UI sign-in

The token never enters the browser, a URL query string or a log line:

1. `exh ui` reads `daemon.json` and calls `POST /v1/ui/code` (bearer token only)
   for a one-time code: `{"code": "…", "expiresAt": "…"}`. A code works once,
   for 120 s, and only in the daemon process that issued it.
2. It opens `http://127.0.0.1:5880/#login=<code>&session=<name>` (`/next/#login=…` with
   `--next`). The part after
   `#` is a URL fragment: browsers never send it to the server, so it cannot
   appear in access or proxy logs.
3. The page posts the code to `POST /v1/ui/login` `{"code"}` and receives an
   `HttpOnly; SameSite=Strict; Path=/` cookie named `exh_ui_<port>`, valid for
   30 days. It then removes the fragment with `history.replaceState`, so the
   code is not left in the address bar or session history.
4. The cookie value is a random id, an expiry and an HMAC-SHA256 over port, id
   and expiry, keyed by
   `~/.exhuman/ui-key` (32 random bytes, mode 0600, created on first use). It
   carries no token and survives daemon restarts on the same port; deleting
   `ui-key` signs every browser out.
5. The cookie is accepted only on same-origin requests: `Sec-Fetch-Site:
   same-origin`, or, when a client sends no fetch metadata, no `Origin` or an
   `Origin` equal to the daemon's own. Together with `SameSite=Strict` this keeps
   other local pages from riding on it (CSRF guard). The HTML is served with a
   strict CSP and `X-Frame-Options: DENY`.

`GET /v1/ui/me` reports `{ok, api, via: "cookie" | "token"}` (401 when signed
out); `POST /v1/ui/logout` clears the cookie. A tab that loses its cookie shows
"run `exh ui` again".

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

### `GET /` and `/assets/*`
The web UI (`apps/web`, built into `apps/web/dist` by `vp run build`
or on demand by `exh ui`). These static files need no auth; everything they do
goes through the routes below. Without a build the daemon answers 503 with a
hint to run `exh ui`.

### `GET /next/*`
The new web UI (`apps/web-next`, built into `apps/web-next/dist` by `vp run build` or on
demand by `exh ui --next`). It is served like the old one, with the same sign-in, cookie and CSP.
Every path below `/next/` that is not a file answers with the page, so its links can be
reloaded. It talks to the daemon only through `/v1/rpc` and the sign-in routes.

### `GET /v1/rpc` (WebSocket)
The `ExhRpcs` contract of [`packages/contracts`](../../packages/contracts) as Effect RPC over a
WebSocket: commands, sessions, events, the viewport, files and setup status. It runs the same
commands on the same sessions and journals as the HTTP routes, so both kinds of client see each
other's edits. The contracts README lists every RPC and the route it stands for.

- **Encoding.** Messages are JSON. Connect with `?serialization=binary` for Effect's schema binary
  format, which carries frames and files as raw bytes. Both ends must use the same build of the
  contract.
- **Who may connect.** The upgrade request needs a loopback `Host`, an allowed `Origin` if it has
  one, and either `Authorization: Bearer <token>` or the web UI's cookie. `?token=` does not work
  here. The cookie counts only when `Origin` is the daemon's own, because browsers do not apply the
  same-origin policy to WebSockets. A refused upgrade gets the usual JSON error as an HTTP response.
- **From a browser** only the cookie works, and only with the daemon's own `Origin` (a page it
  served): a browser cannot set `Authorization` on a WebSocket. `EXH_ALLOWED_ORIGINS` does not apply
  to the socket; it lets a page from another origin past the `Origin` check, but that page still has
  no credential the socket takes.
  Programs that hold the token (Node, the CLI, an MCP host) connect with the header.
- **Limits.** One connection may hold 16 `Events.Subscribe` and `Viewport.Open` streams; the next
  fails with `TooManyStreams`. A subscriber that falls 1024 events behind loses the oldest and gets an
  `events.dropped` event instead, after which it should read again whatever it shows.
- **Viewports** draw only a session that is open. `Viewport.Open` waits while its session is parked,
  ends without an error when it is closed or parked, and never opens one. `Viewport.Frame` opens a
  parked session, as `POST /v1/sessions/:name/frame` does.
- **Results.** A command whose output does not fit the contract still answers, marked
  `outputMismatch: true`, with its output as the daemon made it and its change (left out only if the
  change summary is what does not fit); the daemon logs the mismatch. It ran; do not run it again.
- **Terms.** Nothing here can accept publisher terms. `Setup.Status` and `Setup.Watch` only report.
  `Setup.Watch` looks every 5 s at which file groups are installed; it cannot see the progress
  of a download.

[`test/support/rpcClient.ts`](test/support/rpcClient.ts) is a small client for Node with the token,
and [`ExhClient.ts`](../web-next/src/rpc/ExhClient.ts) is the browser's.

### `GET /v1/commands`
Every command from the spec: `{commands: [{name, group, summary, description, scope, readOnly, journaled, positional, assignments, mcp, examples, notices, inputSchema, outputSchema}]}`.
`mcp` says whether the command is also an MCP tool; `journaled` whether it is an undoable edit.
Schemas are JSON Schema (draft 2020-12). Build forms from `inputSchema`.
`scope` is `session` (needs a session), `daemon` (sessions, daemon status) or
`local` (CLI-only: guide, describe, setup, doctor, daemon.logs — not runnable here).

### `POST /v1/run`
Run one command. Body:

```json
{"command": "body.set", "session": "hero", "input": {"values": {"waist": 64}, "pin": ["height"]}, "cwd": "/abs/dir", "includeImage": false}
```

- Optional `client` names the caller in the journal, history and events
  (`/^[\w.-]{1,32}$/`; `exh` sends `cli`, `exh mcp` sends `mcp`, the web UI
  `web`; default `api`).
- Optional `coalesce` (any string up to 64 chars) groups an interactive
  gesture, e.g. a slider drag, into **one undo step**: a mutating call with the
  same key as the step on top of the undo stack (same command, nothing redone
  since, and nothing else changed in between) replaces that step's end state
  instead of adding a step. The result then includes `coalesced: true`; a drag
  that ends where it started removes the step. Use a fresh key per gesture.
- `session` defaults to `"default"`. `cwd` resolves relative `out`/`path` inputs
  (default: the daemon's working directory); prefer absolute paths from a web client.
- Response: `{"result": …}` — the command's output. The `X-Exh-Ms` header carries the time spent in the daemon (validation, queue, page work, journal), so clients can tell transport overhead from work. Mutating session commands add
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
| control ranges | `body.params`, `face.params`, `hair.params`, `look.params`, `pose.params`, `scene.params` |
| preview | `POST /v1/sessions/:name/frame` (below), or `render {view \| camera, width, height, transparent, background}` |
| daemon, GPU, setup | `daemon.status {gpu: true, setup: true}` |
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

### `POST /v1/sessions/:name/frame`
An interactive preview frame: the image bytes in the response body, with no file,
no journal entry and no `render` event. Body (all optional):

```json
{"view": "front", "camera": {"position": [0, 1.2, 4.6], "target": [0, 0.9, 0]}, "width": 768, "height": 1024, "format": "jpeg", "quality": 0.82, "viewer": "tab-3f2a"}
```

- `view` or `camera` as for `render`; `format` `jpeg` (default), `webp` or `png`;
  `quality` 0.3–1; `width`/`height` 64–2560.
- Latest wins per `viewer`: while a frame renders, a newer request from the same
  viewer replaces any queued one, and the replaced request returns **204** with
  no body. Different viewers do not cancel each other.
- Headers: `X-Exh-Camera` (JSON camera actually used), `X-Exh-Frame-Ms` (time in
  the daemon), `X-Exh-Revision` (journal revision the frame shows).
- Changing only the size, keeping the aspect ratio, does not resize the page; a
  client that alternates draft and full frames should keep one aspect ratio.
  Measured on an M4 (Metal): 384×512 JPEG ≈ 35 ms, 784×856 ≈ 40–60 ms,
  1152×1536 ≈ 50 ms round trip; the first frame after a resize ≈ 110–160 ms.

### `DELETE /v1/sessions/:name`
Close (park) a session. Use `session.close {forget: true}` through `/v1/run` to
delete its stored state too.

### `GET /v1/events` and `GET /v1/sessions/:name/events`
Server-Sent Events for all sessions or one. A `hello` event arrives first, then
one event per change; `: ping` comments every 15 s.

```
event: state.changed
data: {"type":"state.changed","session":"hero","revision":11,"at":"…","stateHash":"2f63ae80fa70e4a4","command":"hair.color","client":"cli","changed":["look.hairColor"]}
```

| event | extra fields |
|---|---|
| `session.opened` | `preset`, `recovered` |
| `session.recovered` | (state restored after a crash or park) |
| `session.closed` | |
| `session.crashed` | `reason` |
| `state.changed` | `command` (incl. `undo`/`redo`), `client`, `changed`, `stateHash`, `merged` (coalesced into the previous step) |
| `command` | one per `/v1/run` from any client: `command`, `client`, `readOnly`, `ms`, `input` (pruned), `ok`, `error`, `changed`, `revision`, `diff` (≤ 8), `path`, `coalesce` |
| `snapshot.created`, `snapshot.restored`, `snapshot.deleted` | `name` |
| `playback.changed` | `clip` (`{id, time, playing}`, or `null` after `animation.stop`); not an edit, so `revision` stays |
| `render` | `path`, `view` |
| `export` | `path`, `format` |

A preview pane can request a new `frame` when `state.changed` arrives. The
`command` events make an activity feed: they show reads and failures too, which
`state.changed` does not. Open event streams count as daemon activity.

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
`~/.exhuman/renders` and `~/.exhuman/exports`. Content types: png, jpeg, webp,
glb, obj, csv, zip, exhuman, humanoit. Other paths are refused. Add `&download=1` for a
`Content-Disposition: attachment` header (a browser download keeps the file name).

### `POST /v1/shutdown`
Parks all sessions and stops the daemon.

## Notes for clients

- Character renders and exports are derived from Epic Games' MetaHuman/Unreal
  Engine content. Export results carry the licence notice in `notices`; show it.
- `setup` (downloads under publisher terms) is deliberately not runnable over
  HTTP or MCP. The person must run `exh setup --accept-terms` themselves.
- The API is versioned by path (`/v1`) and `api` in `daemon.json`/health.
- `?token=` in a URL works for clients that cannot set headers, but URLs end up
  in logs and history; the web UI never uses it.
