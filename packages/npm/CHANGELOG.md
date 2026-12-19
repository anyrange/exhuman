# @anyrange/exhuman

## 0.2.0

### Minor Changes

- eb665ef: `catalog.list eyes` names the colour of each Creator eye preset (for example "dark brown", "grey-green", "hazel") and gives its swatch colours.
- eb665ef: Add the `face-back` render view: the back of the head and shoulders.
- eb665ef: Add `hair.groom taper=0..100`: shortens the hair at the nape and above the ears toward a fade, while the crown and the fringe keep their length.
- eb665ef: Add `lips.set` for the base lip look (colour, lower-lip colour, tint, gloss, corners, definition and the other lip controls), and a `lips` section in `look.params`.
- eb665ef: Add the `plainTee` garment: the tour tee's cut at full length and without the print, for everyday men's and women's looks.
- eb665ef: Add `stubble.set`: procedural stubble and beard shadow on the skin (amount, colour, and the zones mustache, chin, jaw, cheeks and neck), and `--scalp`, the shade of short hair on the scalp under a fade or a buzz cut. `hair.params` reports both.

### Patch Changes

- eb665ef: Groom zones blend across their borders, and a negative zone volume no longer pulls hair under the scalp (the bald notch above the ears with short, tight sides).
- eb665ef: The published CLI no longer depends on vite-plus, so installing it pulls neither vite-plus nor vitest and no longer warns about unsupported Node engines.
- eb665ef: `session.open --path` reopens a saved project idle (not busy with a queued job), reports the preset the project was made from, and keeps the saved state hash.
- eb665ef: Render individual tapered hairs over the beard shadow from `stubble.set`. The hairs follow the face through expressions and appear in GLB exports.
- eb665ef: Keep plain and tour tees over broad shoulders, give the crew neck room over the collarbone and drape extended long tees over the waistband.

## 0.1.0

Initial npm release of the exh CLI, daemon, MCP server and web UI. Character assets are installed separately.
