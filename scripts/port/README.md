# Engine port

The engine is upstream JavaScript being turned into typed TypeScript without changing what it
does (ENGINE-PORT-PLAN §4). Phase 1a did the mechanical part once; the typing batches of phase 1b
add types file by file.

## Phase 1a (done)

`phase-1a.mjs` made four commits, each from the script alone:

| Step | Command | Commit |
| --- | --- | --- |
| rename | `node scripts/port/phase-1a.mjs rename` | `git mv` of the 592 files, contents unchanged (Git sees 100% renames, so `git log --follow` works) |
| specifiers | `node scripts/port/phase-1a.mjs specifiers` | every specifier that names a renamed file now names the `.ts` file, everywhere |
| format | `node scripts/port/phase-1a.mjs format` | `vp fmt` over the 592 files; the engine's fmt ignore list narrowed to what stays upstream |
| header | `node scripts/port/phase-1a.mjs header` | `// @ts-nocheck -- phase-1 untyped; remove when typed (batch Bxx)` on line 1 |

`node scripts/port/phase-1a.mjs survey` lists what the specifier step changes.
[`phase-1a.json`](phase-1a.json) holds the data:

- `files`: the 592 sources and their batch: `F-B`, `B01`-`B24`, `H1`, and `P2` for the 13 mixed
  host files (UI and host in one file) that phase 2 rewrites instead of typing.
- `keptJs`: kept files that stay JavaScript because their source is shipped to users as a file
  (`rig/influences.js`, `hair-studio/locks/portrait-player.js`, both imported with `?raw`).
  Renaming, formatting or typing them would change the export.
- `literals`: path strings that are not specifiers but name a renamed file (code evaluated in
  the page, esbuild input, test loader hooks, hash inputs, files tests read), rewritten by the
  specifier step and declared to the equivalence checker.
- `keepLiterals`: reviewed strings that mention a renamed file and stay: asset-pack table keys,
  a GLSL comment, a route URL, and the two opt-in WebGL tests (adapted in their own commit).

## Typing a batch (phase 1b)

Your files are the ones whose first line names your batch:

```sh
grep -rl 'remove when typed (batch B07)' packages/engine/src
```

For each file: delete the `@ts-nocheck` line, then add types only: parameter and return types,
`import type`, `as`, `!`, `satisfies`, `declare`. Never change an expression, statement,
binding, default, import or export. Shared shapes come from `packages/engine/src/types/*`; new
ones go in `packages/engine/src/types/<batch>.ts` (types only, nothing that survives type
stripping). Write `import type`, never an inline `type` modifier: `import {type X}` leaves an
import behind and fails. A real bug gets a `// TODO(port): ...` note, not a fix.

The gate, in order:

```sh
vp run check:equivalence --mode port      # your files against the phase-1a tree: all pass
vp run typecheck                          # 0 errors (engine: tsconfig.json and tsconfig.worker.json)
vp run port:status --check                # the @ts-nocheck count did not rise
vp run check:specifiers                   # every relative specifier names a file
vp check
vp run --filter @exhuman/engine test <the batch's test files>
vp run golden:check                       # on the machine with the assets
```

`--mode port` reads its base from [`../equivalence/config.json`](../equivalence/config.json)
(`modes.port.base`, the phase-1a header commit) and checks every changed file under
`packages/engine/src/`, so it also sees other batches' files once they are merged; those pass
too. Worker entry points (`*-worker.ts`, `hair-studio/locks/worker.ts`) are type-checked with
the WebWorker library by `packages/engine/tsconfig.worker.json`; modules they import are
checked under both libraries.

Lint stays off for the engine through phase 1 (lint fixes would change code); phase 2 turns it on.

## Counting

`vp run port:status` prints the `@ts-nocheck` files per batch and in total.
[`nocheck-budget.json`](nocheck-budget.json) is the committed count; `--check` (CI) fails when a
batch or the total is higher. After batches merge, lower it with `vp run port:status --update`.

### Behaviour changes during the port

The port checker compares intentional engine changes against the Git blobs listed in
`modes.port.originalBlobs` in [the equivalence config](../equivalence/config.json).
Each entry pins one file after a behaviour change. The checker still compares the entire
file, including new modules, and rejects a deletion or a revert to the phase-1a version.
All other files keep the phase-1a baseline. A typing batch must leave the pins alone.

For a separate behaviour change, review the diff and run the engine tests and goldens.
Use `git rev-parse HEAD:packages/engine/src/path/to/file.ts` on the behaviour commit
to get that file's blob ID. Keep the blob reachable in Git history. An explicit
`--base` compares against that tree without applying the pins.
