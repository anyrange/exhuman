# Equivalence checker

Proves that a moved or ported file still means the same thing as its original: the
port, with TypeScript types erased (`module.stripTypeScriptTypes`, erasable syntax
only), must parse to the same normalised syntax tree as the original. Formatting,
comments, quote style, parentheses and property-key spelling are ignored. Relative
module specifiers are compared as module ids after mapping the original's path, so
a file that moved and had its imports rewritten still passes. Any other change
(an operator, a statement, a guard, a renamed binding, a changed string) fails
with the first differing node and both source lines.

JSX is compiled to calls with esbuild first; text that a formatter split over several lines
counts as the same text.

```sh
vp run check:equivalence --commit <ref>           # one commit against its parent
vp run check:equivalence --base <ref>             # the working tree against a ref
vp run check:equivalence --mode port              # an engine typing batch against the phase-1a tree
vp run check:equivalence --mode phase-1a          # the proof of the phase-1a port commits
node scripts/equivalence/run.mjs [--base <ref>] [--head <ref>] [--map map.json] [files...]
```

- `--base` is the Git ref that holds the originals. Without it the runner uses the mode's
  base, then `EXH_EQUIV_BASE`, then the merge base with `origin/main`. Originals are read
  from Git (`git cat-file`), never checked out. `--head` does the same for the ports; without
  it (and without a mode's head) they come from the working tree. Both need the history: in a
  shallow clone, fetch it first.
- With no files, every code file that differs between the two sides is checked.
- `--map` is a JSON file `{"modules": {orig: port}, "prefixes": {orig/: port/}}` of
  extensionless paths. Exact module entries win over the longest prefix. The default map, in
  `config.json`, is the one of the workspace move. A path it does not name is expected in place.
- `served` in `config.json` names the URL prefixes a dev server maps to folders
  (`{"/src/": "packages/engine/src/"}`), so `import('/src/x.js')` in code that runs in the
  engine page compares as the module `packages/engine/src/x`, like a relative specifier.
- `--if-changed` passes when nothing at all differs within the mode's scope (CI runs the port
  mode on every change; most do not touch the engine). Without it, nothing to compare fails.
- `--config` reads another config file (the tests use it).

## Modes

`config.json` names two modes. A mode sets the base, the head, the map, a `scope` (path
prefixes; only changed files under them are checked), `literals` and `newTypesOnly`.

- **`phase-1a`** proves the mechanical commits of the engine port (ENGINE-PORT-PLAN §4.1):
  base = the commit before the rename (`ffb8401`, whose originals are byte-identical to main at
  `fd45bc7`; it only adds the port script and lets the test runner and two tests accept `.ts`
  or `.js`), head = the `@ts-nocheck` header commit. Scope: `packages/`, `apps/`, `bench/`,
  `scripts/` (`vite.config.ts`, whose fmt ignore list the format step narrows, is configuration).
- **`port`** is the gate of every phase-1b typing batch: base = the phase-1a tree (the header
  commit), the working tree as head, scope `packages/engine/src/`. A new file under
  `packages/engine/src/types/` passes when type stripping leaves nothing of it (interfaces,
  type aliases, `import type`, `export {}`); any code in it fails.

Both base commits must stay reachable from `main`: merge the port's branch with a merge commit,
not a squash or rebase, or update the hashes here.

`literals` declares path strings that are not specifiers but must follow a rename, per file:
`{"apps/server/src/daemon/session.ts": [["/src/automation/headless.js", "/src/automation/headless.ts"]]}`
(inline, or a repository path to a JSON file with a `literals` key, as the phase-1a mode reads
`scripts/port/phase-1a.json`). The checker applies them to the original's string literals,
template chunks and regular expressions before comparing. A declared rewrite that applies
nowhere fails, and so does a declaration for a file that was not checked, so a stale list
cannot hide a difference.

The checker drops extensions from specifiers, so it cannot tell `./x.js` from `./x.ts`.
`vp run check:specifiers` closes that gap: every relative specifier in the engine and in the
code that imports it must name a file. Where Node resolves the code (the engine, its tests, the
setup package, the server, the contracts, the scripts) that means the exact file. Under a
tsconfig with `"moduleResolution": "Bundler"` (the web apps, which only Vite and Vitest load) an
extensionless specifier may name `.ts`, `.tsx`, `.d.ts` or `index.ts`/`index.tsx`, and a
root-absolute `<script src>` in an HTML file may name a file in the app's `public/` folder. A
wrong extension fails everywhere.

## When to run it

On every commit that claims to change no code: moves, reformatting, types-only ports. Keep such
commits free of other edits, and put the result in the commit message. A commit that changes
behaviour fails by design, so this is not a gate for those.

The run fails when

- a pair differs;
- a checked file has no original, unless it is named in `--new a,b`;
- an original has no port any more, unless it is named in `--gone a,b`;
- there is nothing to compare, which usually means the wrong base.

`check-equivalence.mjs` is the pair checker (`--pairs` or two paths). `run.mjs` exports both sides
into a temporary directory and calls it.

## Results for the workspace restructure

- Move, `4f336f9`: 1341 pairs, 1319 pass. The 22 others are the path edits the move needed: the asset,
  table and repository roots in `epic-paths.mjs`, `preview-version.mjs`, `package-reader.js`,
  `tables.js`, the server, the benchmark, the web build and the two root scripts, and cwd-relative
  reads in eight tests.
- Format, `64bc3fc`: 103 pairs, all pass.

## Results for the engine port

- Phase 1a, `vp run check:equivalence --mode phase-1a`: 1090 pairs, all pass, 16
  of them with declared literal rewrites: the 592 renamed sources and 498 other files whose
  specifiers follow them. The 592 also pass against `fd45bc7` directly
  (`--base fd45bc7 --head <header commit> <the 592 files>`).
