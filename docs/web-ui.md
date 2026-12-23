# Web UI

`exh ui --session hero` starts the daemon if needed, builds the UI on first use and opens it at the
daemon's own address (`http://127.0.0.1:5880/` for the default home). The link carries a one-time
code that the page trades for a same-origin cookie. `--no-open` prints the link instead.

The UI edits the same live session as the CLI and MCP, so changes from any side show up everywhere
at once.

- A rail of seven sections (Body, Face, Skin, Hair, Clothing, Pose, Scene) opens an inspector each.
- The viewport is rendered by the daemon and orbits.
- The dock under it shows the activity of every client, the undo history and snapshots.
- **Chat** (`⌘J`) talks to an agent about the character. Its presets recreate a person from photos, copy
  an outfit or a hairstyle, change the age, and more ([agents](agents.md)).
- **Export** in the top bar saves files.
- ⌘K opens a palette that builds a form for any command.
- It follows the system's light or dark theme, and the top bar switches between them.

<p align="center">
  <img src="images/first-03-clothing.webp" width="880" alt="The exhuman web UI with the Clothing section open: eight worn garments with their pictures, the six outfits as pictures, and the character in a plaid shirt, slip dress and beanie in the viewport">
</p>

Its code is in [`apps/web`](../apps/web); its conventions are in
[docs/internals/web-ui.md](internals/web-ui.md).
