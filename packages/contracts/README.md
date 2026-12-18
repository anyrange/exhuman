# @exhuman/contracts

Wire contracts for exhuman, written with Effect Schema (Effect 4.2.0) and Effect RPC. This package holds no I/O. It defines:

- every command (67): its input and output schemas, metadata and examples;
- the domain errors;
- two RPC groups: `ExhRpcs` between clients and the daemon, and `EngineRpcs` between the daemon and the editor page;
- the activity and document-change events;
- shared primitives: branded ids, revision, camera and viewpoint, encoded images.

The CLI, the MCP server, the daemon's handlers and the web client all derive from it. A command is still defined once.

```ts
import { ExhRpcs, EngineRpcs, findCommand, decodeCommandInput, mcpTools } from "@exhuman/contracts";
```

## Layout

| File | Contents |
|---|---|
| `src/primitives.ts` | `SessionName`, `SnapshotName`, `Revision`, `StateHash`, `ClientLabel`, `CoalesceKey` and `ViewerId` (all branded), plus `HexColor`, `FilePath`, `Vec3`, `Camera`, `Viewpoint`, named views and crops, `EncodedImage` (raw bytes), `EditorState`, `ChangeSummary`, `DiffEntry` and the `withDefault` helper. |
| `src/command.ts` | `defineCommand`, `CommandSpec`/`Command`/`AnyCommand`, scope, executor (`runsIn`), group, examples. |
| `src/commands/*.ts` | The 67 command contracts, grouped as in `apps/server/src/commands/`, and the registry (`commands`, `allCommands`, `findCommand`, and the types `CommandInput<N>` and `CommandOutput<N>`). |
| `src/derive.ts` | Everything derived from a command: JSON Schema, CLI fields, `describe`, `/v1/commands` descriptors, MCP tools, input validation, and the person-only (licence terms) guard. |
| `src/errors.ts` | Tagged errors, `ErrorCode`, `HTTP_STATUS`, `exitCodeFor`, `toErrorBody` (the legacy `{code, message, hint, details}` body), and the unions `CommandError` and `ExhError`. |
| `src/events.ts` | `DaemonEvent`: the activity feed and document changes. |
| `src/viewport.ts` | `FrameRequest` and `Frame` for interactive viewports. |
| `src/files.ts` | `Files.Read` stream parts (header, then byte chunks). |
| `src/session.ts`, `src/daemon.ts`, `src/setup.ts` | `SessionInfo`, `DaemonStatus`, `Health`, `SetupStatus` and `SetupProgress`. |
| `src/rpc.ts` | `ExhRpcs` and `invokeRequest`. |
| `src/engine.ts` | `EngineRpcs`. |
| `test/` | Round trips for every binary-carrying payload and every error, contract invariants, and the temporary legacy parity test. |

## How each side derives from it

**CLI.**
- `fields(command)` gives the flags, their kinds, enum values, defaults and descriptions, so the existing `parseCommandArgs` and help work unchanged.
- `command.positional` and `command.assignments` drive bare arguments and `key=value` arguments.
- `describeCommand` and `searchCommands` produce `exh describe`.
- Commands with `runsIn: "cli"` (guide, describe, setup, doctor, ui, daemon.logs) never reach the daemon.
- `run steps.json`, which reads a steps file, stays a CLI special case.

**MCP.**
- `mcpTools()` returns the tool list: the 31 commands marked `mcp: true`, then `describe` and `invoke`. Names come from `toolName`.
- `mcpToolCommand(name)` maps a tool back to its command.
- Before running any command for an agent, call `personOnlyViolation(command, input)`. It returns `TermsRequired` when input sets a field only the person may set (today, `setup --accept-terms`). The MCP server in `apps/server` still works from the zod spec and refuses `setup --accept-terms` itself, in `mcp.ts`.
- For `render` and `render.sheet` (`returnsImage`), pass `includeImage: true`. The image arrives in `InvokeResult.attachments` as raw bytes; MCP base64-encodes it into image content.

**Daemon (server).** Implement the group with `ExhRpcs.toLayer(...)` or `ExhRpcs.of({...})`, and serve it with `RpcServer.layer` over a WebSocket or HTTP protocol. Use `RpcSerialization.layerSchemaBinary()` (raw bytes, 16 MiB frames) or `layerJson`. The daemon does this in [`apps/server/src/rpc`](../../apps/server/src/rpc) at `/v1/rpc`: JSON by default, schema binary with `?serialization=binary` (see [API.md](../../apps/server/API.md#get-v1rpc-websocket)). Until the command bodies are ported, its `Command.Invoke` does this:

1. Refuse input that sets a person-only field, with `personOnlyViolation` (`TermsRequired`), before anything runs.
2. Hand the request to the daemon's command runner (`Manager.run`), the one the HTTP API uses. It refuses commands that run in the CLI (`scope: "local"`, `setup` among them), validates the input with the command's zod spec (so `InvalidInput` carries zod's messages), queues the command on its session, journals edits and announces them.
3. Split the journal's change summary off the result, then decode the output with `command.output` and encode it back, so keys the contract does not declare are not sent.
4. When the output or the change summary does not fit the contract, log it and set `outputMismatch: true`: an output that does not fit is sent as the plain JSON the daemon made, a summary that does not fit is left out. The command ran and may have changed the character; failing would make a client run it again.
5. Return `{output, change, outputMismatch?, attachments, ms}`.

`decodeCommandInput` is not called yet: the zod spec validates until the commands are ported. A ported `Command.Invoke` should:

1. Look up the command with `findCommand`; fail with `UnknownCommand` if there is none.
2. Refuse `runsIn: "cli"` commands, using `runsInDaemon`.
3. Apply `personOnlyViolation`.
4. Decode the input with `decodeCommandInput`. It fails with `InvalidInput` carrying per-field issues, in the legacy message format.
5. Run the command:
   - `runsIn: "page"` commands go to the engine with `EngineRpcs` `Command.Run`;
   - `runsIn: "daemon"` commands run in the daemon's own handler map, keyed by command name;
   - commands with `journaled: true` go through the journal.
6. Encode the output through `command.output`.
7. Return `{output, change, attachments, ms}`.

Key the handler map by command name and check it against `allCommands` at startup, so a missing handler fails at startup rather than at runtime.

**Web client.**
- Create the client with `RpcClient.make(ExhRpcs)`, over the same protocol and serialization as the server.
- Build typed invocations with `invokeRequest("hair.color", {color: "#7b4731"}, {session})`, where the input type is `CommandInput<"hair.color">`.
- Decode `result.output` with `findCommand(name).output` to get `CommandOutput<N>`.
- `Events.Subscribe` replaces `EventSource`.
- `Viewport.Open` plus `Viewport.Update` replace the frame polling.
- The form and help UI can keep using `Command.List`, whose descriptors carry `runsIn`, `batchable` and `personOnly` besides the schemas.

**Engine (page).** The page implements `EngineRpcs`; the daemon is its client over whatever page transport the engine port chooses.
- `Command.Run` is keyed by command name. It covers every `runsIn: "page"` command, plus the page half of daemon commands that read the editor: body.measure, hair.params, clothing.list, scene.params.
- Page function bodies did not move; they stay with the server until the engine port.

## Commands

There are 67 commands: 36 `page`, 25 `daemon` and 6 `cli`. Each `defineCommand` carries:
- `name`, `group`, `summary` and `description`;
- `scope` (local/daemon/session) and `runsIn` (cli/daemon/page);
- `readOnly`, `journaled` (derived as in the legacy spec: session scope and `journal ?? !readOnly`), `batchable` (defaults to session scope) and `mcp`;
- `positional`, `assignments` and `personOnly`;
- `examples` and `notices`;
- `input` and `output`.

`defineCommand` rejects:
- a malformed name;
- a positional, assignments or person-only key that is not an input field;
- a `runsIn` that does not fit the scope.

## Mapping from the current API

### HTTP routes

Routes marked *removed* were used only by the old web UI and are gone from the daemon; the RPC is
the way to reach them now.

| Route | Contract |
|---|---|
| `GET /v1/health` (no auth) | `Daemon.Health` → `Health`. A plain HTTP probe should stay for discovery before a client connects. |
| `GET /`, `/s/*` and `/assets/*` | Static web UI over HTTP; not an RPC. |
| `POST /v1/ui/login`, `POST /v1/ui/code`, `GET /v1/ui/me` | Stay HTTP. They set cookies and gate the connection, which RPC cannot. (`POST /v1/ui/logout`: removed.) |
| `GET /v1/commands` (removed) | `Command.List {search?}` → `{api, commands: CommandDescriptor[]}` |
| `POST /v1/run` | `Command.Invoke` → `InvokeResult`; error `CommandError`. The `X-Exh-Ms` header becomes `InvokeResult.ms`. |
| `GET /v1/sessions` (removed) | Command `session.list`, via `Command.Invoke` |
| `GET /v1/sessions/:name` (removed) | `Session.Get {session}` → `SessionInfo`; error `SessionNotFound` (`notFound`). Unlike the route, it also reports a parked session, with the status `parked`, and does not open it. |
| `GET /v1/sessions/:name/state` | `Session.GetState {session}` → `{state, revision, stateHash}` |
| `POST /v1/sessions/:name/frame` | `Viewport.Frame {session, viewer, request}` → `Frame` or `null` (superseded, formerly 204). The `X-Exh-Camera`, `X-Exh-Frame-Ms` and `X-Exh-Revision` headers become `Frame.camera`, `renderMs` and `revision`. |
| (new) | `Viewport.Open` (a stream of frames, latest wins) and `Viewport.Update` (new camera or size for that viewer) |
| `DELETE /v1/sessions/:name` (removed) | Command `session.close`, via `Command.Invoke` |
| `GET /v1/events`, `GET /v1/sessions/:name/events` (removed) | `Events.Subscribe {session?, types?}`, a stream of `DaemonEvent` beginning with `hello`. A subscriber that falls behind by 1024 events loses the oldest and gets `events.dropped` in their place, which means: read everything again. |
| `GET /v1/files?path=&download=1` (removed) | `Files.Read {path}`, a stream of `FileHeader`, then `FileChunk`s (≤ 1 MiB); error `NotFound` (`file` or `foreignFile`). The client names downloads from the header. |
| `POST /v1/shutdown` | Command `daemon.stop`, via `Command.Invoke` |
| (new) | `Daemon.Status` → `DaemonStatus` (same data as the `daemon.status` command) |
| (new) | `Setup.Status` → `SetupStatus`, and `Setup.Watch`, a stream of `SetupProgress` (read-only) |

Journal, undo, redo, history and snapshots are commands (undo, redo, history, snapshot.create/list/restore/delete/diff, session.reset), reached through `Command.Invoke`. Giving them their own RPCs would define them twice.

### MCP tools

Every tool maps to a command through `toolName`, and runs through `Command.Invoke`, except tools for `cli` commands, which run locally.

| Tool | Contract | Tool | Contract |
|---|---|---|---|
| `doctor` | `doctor` (cli) | `face_set` | `face.set` |
| `session_open` | `session.open` | `face_expression` | `face.expression` |
| `session_list` | `session.list` | `skin_set` | `skin.set` |
| `session_save` | `session.save` | `hair_set` | `hair.set` |
| `undo` | `undo` | `hair_color` | `hair.color` |
| `redo` | `redo` | `hair_groom` | `hair.groom` |
| `snapshot_create` | `snapshot.create` | `clothing_list` | `clothing.list` |
| `snapshot_restore` | `snapshot.restore` | `clothing_add` | `clothing.add` |
| `run` | `run` (batch) | `clothing_look` | `clothing.look` |
| `state_get` | `state.get` | `clothing_remove` | `clothing.remove` |
| `catalog_list` | `catalog.list` | `clothing_dye` | `clothing.dye` |
| `body_params` | `body.params` | `pose_set` | `pose.set` |
| `body_set` | `body.set` | `hands_set` | `hands.set` |
| `body_measure` | `body.measure` | `render` | `render` (image attachment) |
| `face_params` | `face.params` | `render_sheet` | `render.sheet` (image attachment) |
| `export` | `export` | `describe` | `describeCommand`/`searchCommands`, or `Command.List` over RPC |
| | | `invoke` | `Command.Invoke`, which applies `personOnlyViolation` |

### `ExhRpcs`

| RPC | Payload | Success | Error |
|---|---|---|---|
| `Daemon.Health` | — | `Health` | — |
| `Daemon.Status` | — | `DaemonStatus` | — |
| `Command.List` | `{search?}` | `CommandList` | — |
| `Command.Invoke` | `InvokeRequest` | `InvokeResult` (with `outputMismatch: true` when the output does not fit the contract) | `CommandError` |
| `Session.Get` | `{session}` | `SessionInfo` | `SessionNotFound` |
| `Session.GetState` | `{session}` | `SessionState` | `CommandError` |
| `Events.Subscribe` | `{session?, types?}` | stream of `DaemonEvent` | `TooManyStreams` |
| `Viewport.Frame` | `ViewportRequest` | `Frame \| null` | `CommandError` |
| `Viewport.Open` | `ViewportRequest` | stream of `Frame`; waits while the session is parked, ends when it closes, never opens it | `CommandError`, `TooManyStreams` |
| `Viewport.Update` | `ViewportRequest` | void | `CommandError` |
| `Files.Read` | `{path}` | stream of `FilePart` | `NotFound` |
| `Setup.Status` | — | `SetupStatus` | — |
| `Setup.Watch` | — | stream of `SetupProgress` | — |

### `EngineRpcs`

This group follows ENGINE-PORT-PLAN §3.3, adjusted to the real command set.

| RPC | Payload → Success | Plan name |
|---|---|---|
| `Engine.Hello` | `{protocol: 1}` → `{protocol, renderer, vendor, gpuMode?, version?}` | Engine.Hello |
| `Engine.Idle` | — → void (the editor's own ready signal) | new |
| `Document.Get` | — → `{state}` | Document.Get |
| `Document.Restore` | `{state}` → void | Document.Restore |
| `Document.Reset` | `{preset}` → void (`session.reset`) | new |
| `Command.Run` | `{command, input}` → `{output}` | Document.Apply, Body.Measure, Catalog.Read, Motion.Play/Seek |
| `Render.Still` | `RenderRequest` → `{image, camera}` | Render.Still |
| `Render.Sheet` | `{tiles, columns, tileWidth, tileHeight}` → `EncodedImage` | new (`render.sheet` composes in the page) |
| `Export.File` | `{format, resolution?}` → `{name, bytes, notices}` | Export.File |
| `Project.Save` | — → `{name, bytes}` | Project.Encode |
| `Project.Open` | `{bytes}` → void | Project.Decode |

All of them fail with `EngineError`: `InvalidInput` (the plan's EditRejected), `FeatureUnavailable` (rig-locked or not headless), `SetupRequired` (AssetMissing), `EngineFailure` or `EngineBusy`.

The plan's `Render.Preview` stream is not here. The daemon owns latest-wins scheduling per viewer and calls `Render.Still` for each frame. RPC streams cannot take a moving camera as input, so a page-side preview stream would need its own cancel and update channel for no gain. The plan's `EngineUnavailable` is the daemon-side `EngineCrashed`, since the page cannot report its own death.

## Errors

Every code the daemon returns (`apps/server/src/errors.ts`) has a tagged class with structured fields. `message` is derived from the fields, `code` gives the legacy code, and `toErrorBody` produces the legacy JSON body.

| Class | Code | Fields |
|---|---|---|
| `InvalidInput` | `invalid_input` | `reason`, `command?`, `issues?` (`{path, message}[]`), `hint?` |
| `UnknownCommand` | `unknown_command` | `command`, `kind` (command/tool), `hint?` |
| `SessionNotFound` | `no_session` | `session \| null`, `reason` (notSelected/notFound/notLive/notOpen), `hint?` |
| `SessionExists` | `session_exists` | `session`, `live`, `hint?` |
| `SessionBusy` | `session_busy` | `session`, `queued`, `hint?` |
| `EngineBusy` | `session_busy` | `operation` |
| `TooManyStreams` | `session_busy` | `rpc`, `limit`, `hint?` (one connection may hold 16 event and viewport streams) |
| `EngineCrashed` | `page_crashed` | `session`, `reason`, `hint?` |
| `EngineFailure` | `engine_error` | `reason` (≤ 2000 chars), `stage` (start/command/restore/render/export/project), `command?`, `hint?` |
| `FeatureUnavailable` | `unavailable` | `feature`, `reason`, `hint?` |
| `NotFound` | `not_found` | `resource` (snapshot/statePath/file/foreignFile/projectFile/undo/redo/route), `id`, `hint?` |
| `SetupRequired` | `setup_required` | `missing[]`, `reason?`, `hint?` |
| `TermsRequired` | `terms_required` | `requestedBy` (person/agent), `terms?`, `hint?` |
| `DaemonUnreachable` | `daemon_unreachable` | `reason` (notStarted/connectionLost), `logPath?`, `cause?`, `hint?` |
| `Unauthorized` | `unauthorized` | `reason` (token/host/origin/loginCode/codeNeedsToken), `origin?`, `hint?` |
| `InternalError` | `internal` | `operation`, `cause?` |

`CommandError` is the union a command run can produce. `ExhError` adds `EngineBusy`, `TooManyStreams`, `DaemonUnreachable` and `Unauthorized`. The last two belong to the client and the transport, so they appear in no RPC's error schema.

## Licence terms

No RPC and no MCP tool can accept the publisher terms.
- `setup` has `runsIn: "cli"`, so the daemon refuses it.
- `acceptTerms` is declared `personOnly`. `Command.Invoke` refuses it with `TermsRequired` from `personOnlyViolation`, before the command reaches the daemon's runner; the MCP server refuses it itself (`mcp.ts`).
- `Setup.Status` and `Setup.Watch` only report.

`test/contracts.test.ts` checks that no payload in either RPC group, and no MCP tool schema, has a person-only field.

## Design decisions

1. **One generic `Command.Invoke`.** An RPC per command would define each command twice, or generate 67 RPCs whose static types would have to be rebuilt from a tuple. Typing comes from the registry instead (`invokeRequest`, `CommandInput<N>`, `CommandOutput<N>`), and the daemon decodes input per command.
2. **The change summary is separate from the output.** The legacy daemon merged `{changed, revision, diff, coalesced}` into every journaled result without declaring it. It is now `InvokeResult.change: ChangeSummary`, and command outputs declare only what the command returns.
3. **Images are top-level binary attachments.** `imageBase64` is gone from outputs; a render's bytes travel once, as `Uint8Array`, and only when `includeImage` is set. This addresses the benchmark's first finding.
4. **Outputs keep every legacy field.**
   - Fields the implementation demonstrably returns are added as optional; the parity test lists 50 of them.
   - Seven untyped legacy fields are refined: history rows, diff entries, `clothing.visible` items, `hands.set`/`feet.set` values, `scene.params` controls.
   - Engine-produced values stay `Unknown`.
   - Top-level openness matches the legacy schemas: `OpenStruct` where they used passthrough.
5. **`optionalKey`, not `optional`.** JSON cannot carry `undefined`, so explicit `undefined` is rejected. Defaults use `withDecodingDefaultKey` and are annotated so they appear in JSON Schema and help.
6. **Numbers are `Finite` or `Int`.** NaN and Infinity are rejected, as zod rejected them, and `Schema.Number`'s JSON Schema alternatives `"NaN"`/`"Infinity"` are avoided.
7. **Patterns carry the `u` flag.** Effect exports a regex `pattern` to JSON Schema only for `u` regexes; the patterns themselves are unchanged.
8. **Ids are branded in inputs.** `SessionName`, `SnapshotName`, `Revision`, `StateHash`, `ClientLabel`, `CoalesceKey` and `ViewerId` are branded. Events and outputs use plain strings where the daemon echoes unvalidated text.
9. **Events keep the `type` discriminator, not `_tag`.** Payloads stay identical to today's SSE `data`, so a bridge or the old web UI can forward them unchanged.
10. **Viewport.** Effect RPC has no client-to-server streams, so a viewer opens `Viewport.Open` and sends camera or size changes with `Viewport.Update`, keyed by `(session, viewer)`. The server keeps only the newest request and emits only the newest frame. State changes trigger a re-render. `Viewport.Frame` is the one-shot equivalent of today's route.
11. **Files.** `Files.Read` streams ≤ 1 MiB chunks, which stays well inside the schema-binary 16 MiB frame limit. The browser `download` flag is dropped, because the client gets the name from the header.
12. **The JSON Schema output is equivalent to zod's, not byte-identical.**
    - Effect emits `additionalProperties: true` where zod omitted it; both accept and strip unknown keys.
    - `[x,y,z]` tuples use `prefixItems` where zod used `minItems`/`maxItems: 3`.
    - Empty inputs emit `{type: "object", properties: {}}`, because MCP requires an object schema; Effect's own output for `Struct({})` is `{not: {type: "null"}}`.
    - `state.set --value` uses `Schema.Json`, which keeps its description; `Schema.Unknown` drops annotations from JSON Schema.
13. **`hands.set` and `feet.set` are `runsIn: "page"`.** The legacy `run` wrapper only injected a serialized helper into a page call.
14. **`EditorState` stays an opaque `Record<string, unknown>`** until the engine port types the document.
15. **Effect style follows t3code.** That means namespace subpath imports, `XxxRpc` constants, tagged errors with structured fields, inferred types, no comments. Versions come from the workspace catalog.

## Open questions

- **Output encoding.** Outputs are closed structs, so encoding a result through `command.output` drops undeclared keys. That is good for catching drift, but any key a client relies on must be declared. The alternative is to pass page results through unencoded.
- **Document changes from the page.** There is no `Document.Changes` stream. All mutations go through commands today. If the engine ever changes state on its own (animation playback, an asynchronous fit), add a page-to-daemon stream.
- **Setup progress.** `Setup.Watch` only sees which file groups are installed, checked every 5 s. Steps and bytes need a producer: the interactive `exh setup` process has to publish its progress, through a file or IPC, to the daemon.
- **Authentication.** It is at the transport: a bearer token, or the cookie together with the daemon's own `Origin`, on the WebSocket upgrade. An `RpcMiddleware` with `failure: Unauthorized` is the alternative if per-RPC authorization is ever needed.
- **`Command.Run` coverage.** The engine must implement exactly the page commands plus the page halves of `body.measure`, `hair.params`, `clothing.list` and `scene.params`. This could become a field (`pagePart: true`) once the engine port fixes it.
- **Health over RPC.** `Daemon.Health` duplicates the plain `/v1/health` probe. Drop one once the client bootstrap is decided.
- **MCP events.** t3code patches effect 4.2.0 for MCP events. Do the same if the server builds MCP on Effect.

## Tests

```sh
pnpm typecheck                    # tsc, t3code strict settings
pnpm test                         # vp test run
```

- **`test/legacyParity.test.ts` is temporary.** It checks the new contracts against the zod spec they replace:
  - command names and order;
  - all metadata;
  - CLI fields: optionality, defaults, enums and descriptions;
  - input constraints;
  - `describe` output;
  - output shapes;
  - every example: its JSON input, and its CLI line parsed by the legacy argv parser, decoding to the same value.

  It reads the zod spec from `apps/server/src`. Delete it and the `zod` devDependency together with that spec.
- **`test/rpcRoundTrip.test.ts`** sends every binary-carrying payload, success, stream chunk and failure through the exact codecs Effect RPC uses: `codecFor` on payloads, `NonEmptyArray` of chunks, and `Rpc.exitSchema`. It does so under both the JSON and the schema-binary serializations. All fixtures are synthetic bytes.
- **`test/errors.test.ts`** round-trips every error class and variant, checks that every legacy code is covered, and checks the body, HTTP status and exit code mapping.
- **`test/contracts.test.ts`** checks the invariants: examples decode, descriptors and MCP tools derive, input validation reports issues, invoke payloads are typed, no path can accept licence terms, and the event list is complete.
