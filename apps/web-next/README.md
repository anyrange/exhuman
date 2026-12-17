# exhuman web

The browser UI for exhuman. It talks to the daemon through the `ExhRpcs` contract in
[`packages/contracts`](../../packages/contracts) and shows the same sessions the `exh` CLI and MCP
agents edit.

## Run it

```sh
pnpm install --ignore-workspace
vp dev            # http://127.0.0.1:6420, against the in-browser fake daemon
vp check          # format, lint, typecheck
vp test           # unit and data-layer tests, no daemon or assets needed
vp build          # dist/
```

`vp dev` needs nothing else: the fake daemon in `src/fake` runs in the page with synthetic data. In
the dev console, `window.__exhFake.agent("body.set", { values: { waist: 80 } })` makes an edit as if
an MCP agent had sent it.

## Point it at a daemon

The backend is chosen once, at load:

| Setting       | Query string                 | Build variable           | Default                          |
| ------------- | ---------------------------- | ------------------------ | -------------------------------- |
| Backend       | `?backend=fake` or `=socket` | `VITE_EXH_BACKEND`       | `fake` in dev, `socket` in build |
| WebSocket URL | `?rpc=ws://host:port/v1/rpc` | `VITE_EXH_RPC_URL`       | `ws(s)://<page origin>/v1/rpc`   |
| Encoding      | `?serialization=binary`      | `VITE_EXH_SERIALIZATION` | `json`                           |

The query string wins over the build variable. `src/rpc/ExhClient.ts` owns the connection; nothing
else opens one.

## Layout

```
src/
  rpc/          ExhClient (the one connection), typed invoke, errors, file download
  state/        atoms: runtime, event log, command queries, viewport, daemon status
  forms/        JSON Schema → fields, parsing, schema validation, the command runner
  fake/         in-memory ExhRpcs implementation with synthetic frames
  shell/        top bar, rail, palette, export, sections config, app layout
  components/   body/, pose/ and scene/ (built sections), dock/, viewport/, sections/, common/, ui/
  routes/       TanStack file routes: /, /s/$session/body, /pose, /scene, /s/$session/$section
```

## Add a section

`src/shell/sections.ts` lists each section's read command and its edit commands. Without more
work a section renders `GenericSection`: the read command's output and a generated form per
command, all of which refetch when the revision changes. To build one out like Body:

1. Type the read command's output in `packages/contracts`. `useQuery` then returns decoded values,
   and an output that does not fit fails as `UnexpectedOutput`: show `GenericSection` for it.
2. Render controls from it and send edits with `useCommand(site).invoke(name, input, options)`.
   Pass `coalesce` for drags (see `useLiveEdit`) so a drag is one undo step.
3. Read `outsideBySectionAtom(session)` to highlight what another client changed.
4. Give it a static route file like `routes/s.$session.body.tsx`.
