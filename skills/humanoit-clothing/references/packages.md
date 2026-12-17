# Clothing package delivery

Read [the current package guide](../../../docs/packages.md#humanoit-content-library) and [repository rules](../../../AGENTS.md). Paths below start at the repository root.

## Choose the route

| Content | Where it belongs |
| --- | --- |
| Small first-party garment preset, including Sand | Ship the recipe in `src/content/starter.js` and the implementation in the editor. Packages lists Starter as **Included**. Companion supplies the character separately. |
| Saved outfit | Browser storage via `src/clothing/library.js`. Saving an outfit does not distribute a library card. |
| Finger, toe or ankle bands and paths | Use `src/content/accessories.js` and `silver-jewelry.json`. Browser-local collections use `.accessories.json`. For catalog review, `npm run library:accessories -- /path/to/collection.accessories.json` prints pins and metadata for `services/pack-files.json` and `services/accessory-catalog.json`. Preserve the exact input bytes. |
| Optional first-party fabric maps or garment collection | Use verified Content Library data with an editor reader. Check supported kinds before promising a download. |
| External inputs | Follow the publisher review, authorized download or local import process in AGENTS.md. Use `services/package-catalog.mjs`, the verified downloader and private package store. Exclude unclear inputs and restricted derivatives, including previews. |

## Make an optional collection usable

The current [content catalog](../../../services/content-catalog.mjs) and editor support skins and accessories. **There is no general downloadable garment reader yet.** A catalog entry alone cannot dress a character. If a new data format is in scope, implement these pieces together.

1. Define bounded, versioned data for supported cuts, materials and defaults. Keep executable behavior in editor code. Validate IDs, limits, fields and references before use. Follow `src/content/accessory-library.js` for verified reads, `src/platform/content.js` for status and `src/app/settings/content.js` for install handling. Wire installed cards into `src/clothing/panel.js` and their creation and Reset into `atelier.js`. Preserve worn settings and original defaults across package removal or update. Point missing dependencies to Packages and keep unrelated clothes usable.
2. Keep approved files outside the checkout under the private pack's `Addons/` keys. Pin each group, byte count and SHA-256 in `services/pack-files.json`. Register a stable ID, integer version, kind, title, publisher, license, terms, use, source, dependencies and ordered keys in `services/content-catalog.mjs`. Compute revision as UTF-8 byte length, a hyphen and SHA-256 of those same `contentManifest(item)` bytes. Preserve old pins and keys. Enable `distributable` only after clearance. Set `starter: true` only for downloads intended for initial setup.
3. Run `npm run library:import -- <id>` for local installation. For cleared distributable items, verify offline with `npm run library:publish -- <id> --dry-run`. Test missing, corrupt, cancelled, retried and installed states using synthetic fixtures. Check the card after install and after reopening a project. See `tests/platform/content.test.mjs` and `tests/clothing/accessories.test.mjs`.
4. Update `docs/packages.md` and `LICENSES.md`. Follow AGENTS.md for build, audit and license checks. Publishing requires authorization. An approved release uploads verified blobs before the manifest and ships the matching site allowlist. Compatible data uses the existing Companion protocol.

## Private After Hours swatches

The nine map names in `src/clothing/night-surface.js` use the private textiles group. See [package setup](../../../docs/packages.md) for local import, exact pins and reload. Use `textileURL` for available maps. Keep maps and rendered derivatives private. For included cards, use original artwork with no wearer, fitted character geometry or private textures. A different swatch needs its own verified inventory and rights review. The shipped editor retains the procedural fabric when the private group is absent. Test that configuration as well as the private one.
