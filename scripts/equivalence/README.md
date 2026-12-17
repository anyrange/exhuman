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
node scripts/equivalence/run.mjs [--base <ref>] [--head <ref>] [--map map.json] [files...]
```

- `--base` is the Git ref that holds the originals. Without it the runner uses
  `EXH_EQUIV_BASE`, then the merge base with `origin/main`. Originals are read with
  `git show`, never checked out. `--head` does the same for the ports; without it they come
  from the working tree.
- With no files, every code file that differs between the two sides is checked.
- `--map` is a JSON file `{"modules": {orig: port}, "prefixes": {orig/: port/}}` of
  extensionless paths. Exact module entries win over the longest prefix. The default map, in
  `config.json`, is the one of the workspace move. A path it does not name is expected in place.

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
