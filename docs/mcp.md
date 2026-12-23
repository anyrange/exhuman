# MCP

`exh mcp [--session NAME] [--as AGENT]` is a stdio MCP server. It has four tools:

| Tool | What it does |
| --- | --- |
| `exh_run` | Runs a script or a list of steps as one undo step, with the options of `exh run` |
| `exh_call` | Runs any command: `{"command": "render", "input": {"view": "face"}}` |
| `exh_guide` | Ids, ranges and examples for a topic, a command or plain words |
| `exh_status` | Sessions, the current one, and whether the character files are installed |

`exh_run` and `exh_call` take `session` and `agent`. Renders come back as pictures, with their paths.

```json
{"mcpServers": {"exhuman": {"command": "exh", "args": ["mcp", "--session", "my-character"]}}}
```

`exh mcp --tools full` lists one tool per common command (`body_set`, `render`, …) with `describe` and `invoke`
instead. Those names also work without the option.

Give each agent its own session, or its own name in a shared one: see
[Several agents on one character](cli.md#several-agents-on-one-character). If the character files are
missing, `exh_status` says so, and opening a session answers `setup_required`: a person runs `exh setup` and accepts the
publisher terms. No MCP tool can accept them.

The skill in [`skills/exhuman`](../skills/exhuman) teaches an agent the workflow. Copy it into your
agent's skills folder.
