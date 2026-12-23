# Releasing

`packages/npm` is published to npm as [`@anyrange/exhuman`](https://www.npmjs.com/package/@anyrange/exhuman) using [Changesets](https://github.com/changesets/changesets). All other workspace packages are private and never published directly.

## Adding a changeset

User-facing changes require a changeset file under `.changeset/`:

```sh
vp run changeset
```

Choose the semver bump (`patch`, `minor`, `major`) for `@anyrange/exhuman` and write a short changelog entry. Docs, tests and internal refactors do not need a changeset.

## Release workflow

`Release` is a job of the one workflow, [`release.yml`](../../.github/workflows/release.yml). It runs on every push to `main` once the `Public tests and builds` job passes:

1. If `.changeset/` contains pending changesets, it opens or updates a `chore: version packages` PR that bumps `packages/npm/package.json` and updates `packages/npm/CHANGELOG.md`.
2. When that PR is merged, the workflow runs `vp run build`, `vp run assets:audit`, publishes the new version to npm (with provenance), creates the git tag `@anyrange/exhuman@<version>`, and creates a GitHub release.

It runs [`changesets/action`](https://github.com/changesets/action). npm authenticates the workflow by [trusted publishing](https://docs.npmjs.com/trusted-publishers): the package's trusted publisher is `anyrange/exhuman`, workflow `release.yml`, allowed to publish. No npm token is stored anywhere. npm reviews each new version before it is installable, which takes a few minutes after the workflow finishes. A push in that time publishes nothing: [`scripts/release.ts`](../../scripts/release.ts) skips a version that has its tag. The repository's Actions settings must allow GitHub Actions to create pull requests.

To release manually without the version PR:

```sh
vp run version
git add -A && git commit -m "chore: version packages"
git push origin main
```

## Package contents

Node does not strip TypeScript types inside `node_modules`, and the implementation spans private workspace packages. During `prepack`, [`scripts/pack.mjs`](../../scripts/pack.mjs) copies only tracked source files, strips types from the server, contracts and setup modules, bundles the prebuilt web UI (`apps/web/dist`), and copies `LICENSE`, `NOTICE` and `LICENSES.md` into `packages/npm/`. No character assets ever enter the tarball.

Inspect the published tarball locally:

```sh
vp run build && vp run assets:audit
(cd packages/npm && vp pm pack --pack-destination "$TMPDIR")
```
