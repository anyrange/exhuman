# Effect services

Adapted from t3code's [Effect services](https://github.com/pingdotgg/t3code/blob/main/docs/internals/02_effect-services.md)
guide and its [Effect service conventions](https://github.com/pingdotgg/t3code/blob/main/.macroscope/check-run-agents/effect-service-conventions.md)
review check (MIT, © T3 Tools Inc.).

The server in [`apps/server`](../../apps/server) is moving to [Effect](https://effect.website) 4.
Today the daemon is plain TypeScript with zod command specs. New server code, and every module the
port touches, follows the rules on this page. Code that predates them is not a finding until it is
changed. The Effect versions are pinned in the [workspace catalog](../../pnpm-workspace.yaml).

## Where a feature lives

A server capability is a method on a service in its domain folder (`session/`, `engine/`,
`assets/`, `journal/`, ...). Extend the service that already owns the domain; add a new one only
when none does.

exhuman has four transports: the CLI ([`cli.ts`](../../apps/server/src/cli.ts)), the daemon's
HTTP routes ([`daemon/server.ts`](../../apps/server/src/daemon/server.ts)), the MCP server
([`mcp.ts`](../../apps/server/src/mcp.ts)) and the web UI, which calls HTTP. All of them reach
features through the command specs in [`commands/`](../../apps/server/src/commands). A transport
handler does three things: decode the request, call one service method, and map the service's
typed errors to the transport's error. Nothing else. Filesystem, process, browser or journal work,
multi-step dispatch, retries and rollback belong in the service.

The reason is reach. People use the CLI and the web UI, agents use MCP, and scripts use HTTP.
Logic written into one handler is missing from the others, and testing it needs a running daemon.
Plain functions for pure work (a slug, a diff, a colour conversion) are fine next to the service;
the capability itself is the method.

Page functions in a command spec (`page`) run inside the engine page and are serialized with
`Function.prototype.toString`. They are not services and cannot use Effect; keep them small and
self-contained, and keep the orchestration around them in the daemon.

## Shape of a service module

One module per service, in this order: imports, errors and schemas, the `Context.Service` tag with
its interface inline, `make`, then `layer`.

```ts
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as FileSystem from 'effect/FileSystem'

export class JournalWriteError extends Schema.TaggedError<JournalWriteError>()('JournalWriteError', {
  session: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Failed to write the journal for session ${this.session}.`
  }
}

export class Journal extends Context.Service<
  Journal,
  {readonly append: (input: {readonly session: string}) => Effect.Effect<void, JournalWriteError>}
>()('exh/session/Journal') {}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem
  // ...
  return Journal.of({append})
})

export const layer = Layer.effect(Journal, make)
```

- **Imports.** Import Effect modules as namespaces from their subpaths:
  `import * as Effect from 'effect/Effect'`, never `import {Effect} from 'effect'`. Consumers use a
  service module the same way: `import * as Journal from './Journal.ts'`, then `yield* Journal.Journal`
  and `Journal.layer`. Never `import {layer as journalLayer}`. Named imports are fine for packages
  like `@exhuman/contracts` and for modules used only for a pure helper, error, schema, config value
  or type. A barrel exposes a whole service module as `export * as Journal from './Journal.ts'`.
- **Interface.** No standalone `FooShape`; name the type `Foo['Service']`.
- **Dependencies** come from the environment (`yield* FileSystem.FileSystem`), never as parameters to
  `make`, so the types of `make` and `layer` show what they need. Never hide one in a module global,
  a closure over a singleton, or a `Layer.succeed` that calls runtime-backed or imperative APIs.
  Tests may pass service instances directly. Configuration, immutable values and deliberate
  callbacks are fine as parameters; they aren't services.
- **`make`** exists when the module owns construction and stays private unless another module
  imports it. Don't write `make = Effect.succeed(...)` to force `Layer.effect`; use the constructor
  that fits, like `Layer.succeed` or `Layer.sync`.
- **Names.** A module named for its implementation uses plain `make` and `layer`. A port module
  that also holds implementations names them, like `makeChromeEngine` and `layerChrome`.
- **Moves.** Moving a service deletes the old files and updates every consumer, including MCP,
  tests and integration harnesses. No re-export shims.
- **Tests** exercise behaviour through the service, with test layers only for external
  dependencies (Chrome, the filesystem, the clock). Don't mock the logic under test. Use
  `@effect/vitest` in `apps/` and `packages/contracts`.

## Effect functions and tracing

Reusable functions use `Effect.fn('Service.operation')`, not an arrow or declaration returning
`Effect.gen`. The named form creates a span; `Effect.fn(function* ...)` only captures stack frames.
Keep `Effect.gen` for inline programs and layer construction. Use `Effect.fnUntraced(function* ...)`
for inline handlers that share the enclosing operation's span.

Default to named spans for service operations and I/O. Use `Effect.fnUntraced` deliberately for
per-frame or per-event work, tight loops, or helpers already covered by the same operation's span,
and say why beside the function. Move existing span names into `Effect.fn` instead of adding a
second span for the same operation; annotate the current span for attributes that depend on
arguments.

Pass effect combinators after the generator body. Use `Effect.fn.Return<A, E, R>` when the generator
needs an explicit return type, and preserve generic parameters, laziness, scope and interruption.

## Runtime boundaries

`ManagedRuntime.make`, `runPromise` and `runPromiseExit` belong at application and framework
boundaries: the CLI entry, the HTTP adapter, the MCP SDK callbacks, React. Never in a domain
service, the journal, or a service constructor. A named adapter may bridge a service into a
Promise API, but no Effect service depends on it.

Compose a shared resource (the Chrome browser, the Vite server) once in an application-owned layer
and provide it to the transports. Don't create a runtime per feature to hand it out. When
acquisition can fail and callers need a fallback (no GPU, no assets), keep the failure typed: an
error on the operation or an explicit optional-service layer.

## Errors

- **Attributes.** Failures are `Schema.TaggedError` classes with structured attributes: the
  operation or stage, the session or resource, a normalized category. The message is fixed or built
  from those attributes, never from `cause` or a stringified defect.
- **Cause.** An error that wraps a failure keeps the immediate underlying error as `cause`; make it
  required when every construction wraps one. Validation and domain errors have none.
- **Safe values.** Attributes and log annotations stay bounded: no raw payloads, command arguments
  or output, tokens, sign-in codes or file contents. The exact value lives only in `cause`.
- **Translation.** Construct the error where the failure happens and map it to the transport's
  shape (`{error: {code, message, hint}}`, exit codes, MCP `isError`) only in the transport. Pass
  domain errors through; wrap only unknown or lower-level failures.
- **Discriminators.** Don't encode one distinction twice, as a specific tag and a single-value
  `kind` literal. Split classes when the distinction drives control flow or the user-facing
  message. The error codes agents see (`unavailable`, `page_crashed`, `invalid_input`, ...) are
  behaviour, and a refactor keeps them.
- **Mappers.** Don't write a helper that only does `(...args) => new SomeError({...args})`.
- **Predicates** are exported directly as `export const isFoo = Schema.is(Foo)`.
- **Catching.** Catch known tags with `Effect.catchTags({...})`, even for one tag.

## Before you push

- Does any handler you touched do more than decode, call and map errors?
- Can the CLI, MCP and the web UI all reach this capability? If not, is that deliberate?
- Did you extend the domain's existing service before adding a new one?
- Does every directive that disables a lint or type diagnostic say why?
