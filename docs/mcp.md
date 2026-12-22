# MCP

`exh mcp [--session NAME] [--as AGENT]` is a stdio MCP server. Its tools come from the same command contracts as the
CLI: direct tools for the common commands (`session_open`, `body_set`, `hair_set`, `clothing_add`,
`pose_set`, `render`, `render_sheet`, `export`, `undo`, `snapshot_restore`, …) plus `describe` and
`invoke` for the rest. `render` and `render_sheet` return the PNG inline with its path. The server's
instructions are `exh guide`.

```json
{"mcpServers": {"exhuman": {"command": "exh", "args": ["mcp", "--session", "my-character"]}}}
```

Give each agent its own session, or its own name in a shared one: see
[Several agents on one character](cli.md#several-agents-on-one-character). If the character files are
missing, opening a session answers `setup_required`: a person runs `exh setup` and accepts the
publisher terms. No MCP tool can accept them.

The skill in [`skills/exhuman`](../skills/exhuman) teaches an agent the workflow. Copy it into your
agent's skills folder.
