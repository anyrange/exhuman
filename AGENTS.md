# Working on Humanoit

Read the [Humanoit clothing skill](skills/humanoit-clothing/SKILL.md) before assigning, creating, fitting, matching, reviewing or packaging Clothing Library garments, shoes or accessories. Makers, reviewers and the lead all apply its visual acceptance criteria.

## Keep restricted assets out of the repository

For every change, check what will enter Git, the web build and the Companion installer. If redistribution is prohibited or unclear, keep the files out of all three. This applies to models, weights, rigs, textures, datasets and any restricted derivatives, including converted files, previews, test fixtures and data embedded in source. Use synthetic fixtures for tests.

## Add external assets through Companion

Commit the integration code, package metadata and required notices. Let users obtain the actual files on their own machines through **Settings → Integrations → Packages**.

1. Check the publisher’s terms for the intended use and download method. If automated downloads are allowed, fetch directly from an authorized source after the user reviews the terms and chooses **Download**. Otherwise, support local import of a copy the user is authorized to use. If neither path is clear, leave the asset out and flag the issue.
2. Follow [the package catalog](services/package-catalog.mjs). Record the publisher, terms, revision, source, expected byte count and SHA-256. The browser requests a package by ID. Companion controls the source and destination.
3. Reuse [the verified downloader](services/package-download.mjs) and [package store](services/package-store.mjs). Keep downloads, conversion work and installed files in private storage outside the checkout. When a package is missing, guide the user to setup and keep unrelated features available.
4. Update [package setup](docs/packages.md) and [license notices](LICENSES.md). Test missing, invalid and successfully installed packages.

## Before committing

Inspect the staged files and run `npm run packages:audit -- --source-only`. For packaging changes, rebuild the affected artifacts and run `npm run packages:audit` to check them too. Run `npm run licenses:check` when dependencies or notices change. The audit catches known files and patterns. Always review the rights for new inputs separately.

## Working on exhuman

exhuman is the agent-facing layer of this fork: the `exh` CLI, its daemon and the MCP server live in [`exhuman/`](exhuman/). Read the [README](README.md#how-it-works) for the architecture and [`exhuman/API.md`](exhuman/API.md) for the daemon API.

- **Keep the upstream tree intact.** The editor under `src/`, `services/` and `companion/` is Humanoit's. Prefer small, surgical hooks (like [`src/automation/headless.js`](src/automation/headless.js)) over edits, and do not reformat upstream files.
- **One spec per command.** Add or change commands in [`exhuman/src/commands/`](exhuman/src/commands/): a zod input/output schema, a summary, examples and either `page` (runs in the editor page with `window.exhuman`) or `run` (runs in the daemon). CLI flags, help, `exh describe`, MCP tools and HTTP validation follow automatically. Set `mcp: true` only for commands common enough to be direct MCP tools; the rest stay reachable through `invoke`. Page functions are serialized with `Function.prototype.toString`, so they must not reference anything outside their body.
- **Drive the editor, not the UI.** Call the functions the panels call (`ctx.edit`, the modules exposed on `window.exhuman.modules`) and wait on real ready signals (`h.idle()`), never on sleeps or clicks. Report features that cannot run headlessly as `unavailable` errors.
- **TypeScript is erasable-only** (Node type stripping, no build). Run `npm run typecheck`.
- **Tests:** unit tests in `exhuman/test/*.test.ts` must not need assets, Chrome or a daemon; they run in `npm run test:public`. End-to-end tests go in `exhuman/test/integration/` (`npm run test:exh`) and must skip cleanly when assets or Chrome are missing. Write their outputs outside the checkout.
- **Assets:** `exh setup` installs into `~/.exhuman/assets` (or `$EXH_HOME`) only after the user accepts the printed terms. Never commit renders, exports, GLBs, projects or any file derived from the Epic character, and never add an MCP/HTTP path that accepts terms on the user's behalf.
