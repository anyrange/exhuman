# Effect services

How new server code in [`apps/server`](../../apps/server) is written while the daemon moves to
[Effect](https://effect.website) 4. The approach follows
[t3code](https://github.com/pingdotgg/t3code)'s; see [LICENSES.md](../../LICENSES.md#ideas-and-documentation).

The daemon today is plain TypeScript: zod command specs, a session manager, a journal and one
shared Chrome. It is being ported module by module. Apply this page to modules you add or port. Do
not convert a module only because you edited a line in it. Versions are pinned in the
[workspace catalog](../../pnpm-workspace.yaml).

## The path of a request

```
exh CLI ─┐
web UI  ─┼─► POST /v1/run ─► command spec ─► session queue ─► engine page (`engine`)
exh mcp ─┘                                                └─► daemon code (`run`)
```

Every entry point ends in the same command spec in
[`commands/`](../../apps/server/src/commands), which is why a new spec shows up in the CLI, the API,
the UI palette and MCP at once. Keep it that way:

- [`cli.ts`](../../apps/server/src/cli.ts), [`mcp.ts`](../../apps/server/src/mcp.ts) and
  [`daemon/server.ts`](../../apps/server/src/daemon/server.ts) translate formats. If you are about
  to write a file, retry, or call a second command in one of them, the code belongs in a service
  and the spec's `run` should call it.
- Engine commands ([`packages/engine/src/commands`](../../packages/engine/src/commands)) make one
  change to the character and are reached over the engine RPC. Queueing, journaling and timeouts stay on the daemon side.
- Pure helpers (parsing a PNG header, formatting a size) are ordinary functions. Only things that
  hold a resource or touch the outside world become services.

The services the port is heading for are the ones the daemon already has under other names: the
engine host (Chrome and the page server), the session manager, the journal, the asset setup and the web UI
build. Add to one of those before inventing another.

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
| Running | Only the CLI's entry file, the HTTP adapter, MCP callbacks and React call `runPromise`. |
| Sharing | Chrome and the page server exist once per daemon. Their layer is built once, in the daemon's main file. |

## Errors that agents read

An agent decides its next step from `{error: {code, message, hint}}`, the CLI's exit code and MCP's
`isError`, so those are API. A port keeps every existing code: `unavailable`, `page_crashed`,
`invalid_input` and the rest.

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

Run the real service with a test layer for what it cannot have in a unit test: the filesystem,
Chrome, the clock. Use `@effect/vitest`. If a test has to replace the service it is about, the
service is doing two jobs. Behaviour that needs the real engine goes to
[`test/integration`](../../apps/server/test/integration), which starts its own daemon.
