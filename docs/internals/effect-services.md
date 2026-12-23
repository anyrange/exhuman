# Effect services

How the daemon in [`apps/server`](../../apps/server) is built with
[Effect](https://effect.website) 4. The approach follows
[t3code](https://github.com/pingdotgg/t3code)'s; see [LICENSES.md](../../LICENSES.md#ideas-and-documentation).
Versions are pinned in the [workspace catalog](../../pnpm-workspace.yaml).

## The path of a request

```
exh CLI ─┐
exh mcp ─┼─► POST /v1/run ─┐
web UI  ─┴─► /v1/rpc ──────┴─► CommandRunner ─► session queue ─► engine page (Command.Run)
                                                             └─► handler in the daemon
```

Every command is declared once, in [`packages/contracts`](../../packages/contracts/src/commands). The CLI,
the API, the UI palette and MCP all read it from there. Keep it that way:

- [`cli.ts`](../../apps/server/src/cli.ts), [`mcp.ts`](../../apps/server/src/mcp.ts),
  [`daemon/server.ts`](../../apps/server/src/daemon/server.ts) and [`rpc/`](../../apps/server/src/rpc)
  translate formats. If you are about to write a file, retry, or call a second command in one of
  them, the code belongs in a service or a handler.
- Engine commands ([`packages/engine/src/commands`](../../packages/engine/src/commands)) make one
  change to the character. Queueing, journaling and rollback stay in the daemon.
- The CLI starts without loading Effect or the contracts: it reads
  [`commands.json`](../../apps/server/src/commands.json), which `vp run commands:generate` writes from the
  contracts.
- Pure helpers (parsing a PNG header, formatting a size) are ordinary functions. Only things that
  hold a resource or touch the outside world become services.

## The services

| Service ([`services/`](../../apps/server/src/services)) | Its one job |
| --- | --- |
| `CommandRunner` | Decode, find the handler, queue, journal, announce |
| `Sessions` | Open, find, reopen, list, park and close sessions |
| `SessionStore` | Sessions on disk |
| `EngineHost` | The page server and the shared Chrome |
| `EngineTransport` | The WebSocket the engine pages connect to |
| `Files` | Files written for people, and reading them back |
| `EventHub` | The activity feed |
| `Activity`, `Shutdown` | When the daemon was last used, and stopping it |
| `Setup` | Which character files are installed |
| `DaemonLog` | The log file |

The [agents inside](../agents.md) have theirs in [`agents/`](../../apps/server/src/agents):

| Service | Its one job |
| --- | --- |
| `Agents` | Conversations and recreations, by the session they are about |
| `NestHost` | Nest, started on first use; a test gives it scripted agents |
| `Desk` | Runs the commands of an agent, on its session and with files only where agents may write |

The installer behind `exh setup` has services of its own, in
[`packages/setup/services/`](../../packages/setup/services), beside the converters, pins and scripts
they use. The CLI and the daemon's `Setup` build them for one call and let them go:

| Service | Its one job |
| --- | --- |
| `Installer` | The run through the groups, its progress lines and the optional packages |
| `Converters` | Make a group's files from its publisher files, each checked against its pin |
| `Python`, `Decoder` | The private Python and Epic's texture decoder: check, install, use |
| `Downloads` | Pinned publisher files: resumable, checked, cached by their SHA-256 |
| `PackageStore` | The installed files: read them checked, replace a group at once |

[`LiveSession.ts`](../../apps/server/src/services/LiveSession.ts) is not a service: `Sessions` makes one per open
session. [`daemon/layer.ts`](../../apps/server/src/daemon/layer.ts) wires everything, and
[`daemon/main.ts`](../../apps/server/src/daemon/main.ts) is one scoped program: closing it stops the server,
saves and closes the sessions, then closes Chrome. Add to one of these before inventing another.

## A service, start to finish

```ts
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as FileSystem from 'effect/FileSystem'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'

export class SnapshotReadError extends Schema.TaggedError<SnapshotReadError>()('SnapshotReadError', {
  session: Schema.String,
  snapshot: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Cannot read snapshot ${this.snapshot} of session ${this.session}.`
  }
}

export class Snapshots extends Context.Service<
  Snapshots,
  {readonly read: (session: string, snapshot: string) => Effect.Effect<Uint8Array, SnapshotReadError>}
>()('exh/Snapshots') {}

const make = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem
  const read = Effect.fn('Snapshots.read')(function* (session: string, snapshot: string) {
    return yield* files
      .readFile(`${session}/${snapshot}.json`)
      .pipe(Effect.mapError(cause => new SnapshotReadError({session, snapshot, cause})))
  })
  return Snapshots.of({read})
})

export const layer = Layer.effect(Snapshots, make)
```

What the example shows, and what we hold each other to:

| Topic | Rule |
| --- | --- |
| Imports | One namespace per Effect subpath, as above. Our own service modules too: `Snapshots.layer` reads better than a renamed import. Types and pure helpers can be imported by name. |
| File | One service per file: errors, the tag with its interface, `make`, `layer`. There is no second name for the interface; refer to `Snapshots['Service']`. |
| Dependencies | `yield*` them inside `make`. A parameter or a module-level variable would hide them from the layer's type, and then a test cannot replace them. Plain settings may be parameters. |
| Spans | A public operation is an `Effect.fn('Service.operation')`, so a slow command can be read from its trace. Code that runs per frame or per server-sent event uses `Effect.fnUntraced`, with a comment. |
| Running | Only the CLI's entry files, the HTTP adapter, MCP callbacks and React call `runPromise`. |
| Sharing | Chrome and the page server exist once per daemon. Their layer is built once, in `daemon/main.ts`. |

## Errors that agents read

An agent decides its next step from `{error: {code, message, hint, fix}}`, the CLI's exit code and MCP's
`isError`, so those are API. The errors a command can answer with are classes in
[`packages/contracts`](../../packages/contracts/src/errors.ts). Anything else goes to the log, and the client gets
`internal`.

- Fail with a tagged error that carries what a reader needs (which session, which file, which
  step), and keep the original failure in `cause`. An error that did not come from another failure,
  such as a rejected input, has no `cause`.
- Build the message from those fields. Text from `cause` may contain a path, a token or a page's
  content, so it goes to the daemon log and never into a message or a span attribute.
- Map to a code once, in the transport. A service does not know about HTTP status or exit codes.
- If callers react differently to two situations, they are two classes. If nobody does, one class
  with a field is enough.
- Missing assets, no Chrome and no GPU are normal on many machines. Give them their own errors so
  commands can answer `unavailable` with a hint instead of crashing.

## Testing a service

Run the real service with a test layer for what it cannot have in a unit test. For the daemon that is
the engine: [`test/support/standIn.ts`](../../apps/server/test/support/standIn.ts) is an `EngineHost` whose pages
hold a synthetic document, and `startServices` or `startDaemon` run everything above it. Use `@effect/vitest`. If a test has to replace the service it is about, the
service is doing two jobs. Behaviour that needs the real engine goes to
[`test/integration`](../../apps/server/test/integration), which starts its own daemon.
