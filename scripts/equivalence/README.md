# Equivalence checker

Proves that a moved or ported file still means the same thing as its original: the
port, with TypeScript types erased (`module.stripTypeScriptTypes`, erasable syntax
only), must parse to the same normalised syntax tree as the original. Formatting,
comments, quote style, parentheses and property-key spelling are ignored. Relative
module specifiers are compared as module ids after mapping the original's path, so
a file that moved and had its imports rewritten still passes. Any other change
(an operator, a statement, a guard, a renamed binding, a changed string) fails
with the first differing node and both source lines.

```sh
vp run check:equivalence                          # base and map from config.json
node scripts/equivalence/run.mjs --base <ref> --map map.json [--json] [port files...]
```

- `--base` is the git ref that holds the originals. They are read with
  `git show`, never checked out.
- `--map` is a JSON file `{"modules": {orig: port}, "prefixes": {orig/: port/}}` of
  extensionless paths. Exact module entries win over the longest prefix.
- With no files, every `.js/.mjs/.ts/.mts` file under the `include` directories is
  checked. Files with no original at the base are listed and skipped. JSX and TSX
  are not parsed. Check them with `git diff -M` (they must be 100% renames).

`config.json` pins the base and map used for the P0 workspace move: base `a256d79`
(the last commit before the move) with the layout map from that commit. A port
phase sets its own base and map. Pass them explicitly rather than editing the
shared defaults.

`check-equivalence.mjs` is the pair checker (`--pairs` or two paths). `run.mjs`
exports the originals into a temporary directory and calls it.

## Result for the workspace move

Against `a256d79`, 1294 pairs are checked: 1275 pass and 19 differ. The 19 are the
path-root edits the move needed, and they are listed in the move commit: three
specifiers held in variables, Python `runpy` paths and cwd-relative reads in tests,
`epic-paths.mjs`, `preview-version.mjs`, `apps/server/src/{paths,setup,ui}.ts`,
`daemon/engine.ts`, and `bench/{compare,lib,run}.ts`.
