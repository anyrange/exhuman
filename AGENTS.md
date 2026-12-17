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
