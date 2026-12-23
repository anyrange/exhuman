# exhuman web

The browser UI for exhuman. It talks to the daemon through the `ExhRpcs` contract in
[`packages/contracts`](../../packages/contracts) and shows the same sessions the `exh` CLI and MCP
agents edit.

## Run it

On the real character, with the assets installed (`exh setup`):

```sh
exh ui                    # builds it if needed, opens http://127.0.0.1:5880/ signed in
exh --session hero ui     # straight into one session
```

The daemon serves the build at `/` (the old address `/next/` redirects there for one release). From
a checkout, use `vp run exh ui` after `source .exh-home/env`, so that it starts this checkout's own
daemon. `exh ui` rebuilds when a source is newer than the build; `vp run --filter @exhuman/web build`
does it by hand.

To work on it, from the workspace root:

```sh
vp install
vp run dev                                                        # live reload on this checkout's daemon
vp run --filter @exhuman/web dev                                  # live reload on the fake daemon
vp run --filter @exhuman/web test                                 # no daemon or assets needed
vp run --filter @exhuman/web typecheck
vp run --filter @exhuman/web build                                # dist/
```

Both dev servers listen on http://127.0.0.1:6420 (`PORT` changes it). `dev:daemon` finds the daemon
of your `EXH_HOME`, passes `/v1` on to it and prints a sign-in link that works once. The daemon
must be running; any `exh` command starts it. `vite/daemon.ts` holds the proxy; the token stays in
that process and never reaches the page.

The fake daemon in `src/fake` runs in the page with synthetic data. In the dev console,
`window.__exhFake.agent('body.set', {values: {waist: 80}})` makes an edit as if an MCP agent had
sent it.

Its agents are scripted. Any message gets an answer with edits and pictures, and the preset "Recreate a
person from photos" goes through all five parts. Some things only show when asked for:

| Do this                                         | To see                                      |
| ----------------------------------------------- | ------------------------------------------- |
| Send "limit", "sign in" or "fail"               | A chat that fails, and what it advises      |
| Recreate with "child" in the message            | A recreation that is refused                |
| Recreate with "fail" in the message             | One that breaks off at the hair             |
| `window.__exhFake.signIn(false)`, then open Chat | A computer with no agent that can work      |
| Add `?pace=150` to the address                  | The same, quicker: a beat in milliseconds   |

## Point it at a daemon

The backend is chosen once, at load:

| Setting       | Query string                 | Build variable           | Default                                            |
| ------------- | ---------------------------- | ------------------------ | -------------------------------------------------- |
| Backend       | `?backend=fake` or `=socket` | `VITE_EXH_BACKEND`       | `fake` in `dev`, `socket` in `dev:daemon`; builds: always `socket` |
| WebSocket URL | `?rpc=ws://host:port/v1/rpc` | `VITE_EXH_RPC_URL`       | `ws(s)://<page origin>/v1/rpc`                     |
| Encoding      | `?serialization=binary`      | `VITE_EXH_SERIALIZATION` | `json`                                             |

The query string counts only under `vp dev`, where it wins over the build variable. A build ignores
it and never contains the fake: `vite/noFake.ts` fails the build if a module of `src/fake` gets in.
`src/rpc/ExhClient.ts` owns the connection; nothing else opens one.

The Clothing library shows the rendered picture `catalog.list` names for each garment and outfit
(`picture`, served by the daemon at `/thumbs/garments/`). A drawing stands in while a picture loads,
when it fails and when there is none: in the fake daemon, and for accessories from installed packs.

## Layout

```
src/
  rpc/          ExhClient (the one connection), typed invoke, errors, file download
  state/        atoms: runtime, event log, command queries, viewport, daemon status, open dialogs
  forms/        JSON Schema → fields, parsing, schema validation, the command runner
  fake/         in-memory ExhRpcs implementation with synthetic frames
  shell/        top bar, rail, palette, export, sections config, app layout
    session/    the session menu and its dialogs: new, save, reset, delete
  components/
    inspector/  the one control set every section is built from
    digits/     hand and foot controls, shared by Body (shape) and Pose (pose)
    body/ face/ look/ hair/ clothing/ pose/ scene/
                what is particular to each section
    sections/   the generic section: a form per command
    agent/      the chat with the agents: presets, messages, the parts of a recreation
    dock/ viewport/ common/ ui/
  routes/       TanStack file routes: /, /s/$session/{body,face,look,hair,clothing,pose,scene},
                and /s/$session/$section for anything without its own page
```

Each route is its own chunk. The chat, the palette, the export dialog, the session dialogs and the command
forms load when they are first opened.

## The chat

One panel beside the viewport (⌘J, or **Chat** in the top bar) holds every conversation about the open
character. There is one kind of chat. `components/agent/presets.ts` lists the ready-made ways to begin
one: most only fill the message, and those with `photos` first ask for some. `recreate` starts the
`recreate` command instead of `agent.send`; its chat shows the parts of the person, and goes on with
the agent that made them once that is over.

- `Agent.Watch` gives a conversation and then its events, which `foldWatch` applies. Import only
  `@anyrange/nest/schemas`; the rest of Nest is for the daemon.
- `agent.list` and `recreate.status` are read again on `agents.changed`, not on each revision.
- `toolWords.ts` says what a tool call did in plain words. Its input and result are one click away.
- `readPicture.ts` turns a picture upright and makes it small enough before `Agent.KeepPicture`.
- `markdown.ts` parses the little markdown that agents write into data. No HTML is ever rendered.

## Inspector controls

Sections do not draw controls of their own. `components/inspector` has:

| Piece                                  | Use it for                                                       |
| -------------------------------------- | ---------------------------------------------------------------- |
| `SectionFrame`, `HeaderAction`         | Header, loading, read failure, and the fallback to forms         |
| `SectionControls`                      | The outside-edit banner and the scroll area                      |
| `ControlGroup`, `GroupReset`           | A fold with a title, a quiet note and an action                  |
| `ValueRow`                             | A number: slider, field, reset or pin, solver or other-side mark |
| `ColorRow`, `SelectRow`, `SwitchRow`   | The same row with another control                                |
| `ControlRow`                           | The bare grid, for a row with something unusual in it            |
| `OptionGrid`, `Segments`, `SidePicker` | Pick one, with or without a picture                              |
| `Toolbar`                              | Search and group filters                                         |
| `useSectionRead`, `useCatalog`         | The section's read command and the catalogs                      |
| `useLiveEdit`, `useAction`, `useSend`  | Drags and single commands, with their error                      |
| `useTouched`                           | Which controls another client just changed                       |

They agree on a few rules:

- A value on screen is one the daemon confirmed, or the one being dragged. Nothing is optimistic.
- A bright fill means someone set the value. A muted one is the default, or what the solver chose.
- The slot at the right of a row undoes it: a pin in Body, a reset arrow elsewhere, and only when
  there is something to undo.
- An error sits under the control that caused it. A feature the daemon cannot offer is muted text
  and a disabled control.
- An edit from another client shows once in the banner and flashes the rows it changed.

## Add a section

`src/shell/sections.ts` lists each section's read command and its edit commands. Without more
work a section renders `GenericSection`: the read command's output and a generated form per
command, all of which refetch when the revision changes. To build one out:

1. Type the read command's output in `packages/contracts`. `useSectionRead` then returns decoded
   values, and `SectionFrame` falls back to the forms when an output does not fit.
2. Build rows from `components/inspector` and describe each edit with `call(name, input)`. A drag
   shares one coalesce key, so it is one undo step.
3. Give `useTouched` a flat record of the section's values, keyed by control id, to mark what
   another client changed.
4. Give it a static route file like `routes/s.$session.body.tsx`, and map its state paths in
   `sectionForPath` in `src/state/eventLog.ts`.

## What the UI needs from the daemon

Everything below works around something today. The workaround is named so that it can be removed
once the daemon does its part. Types are written as the decoded output.

### Read commands

- **`pose.params`**: the *shape* controls of hands and feet, next to the pose controls it has.
  `src/components/digits/shapes.ts` restates these 305. Also `preset: {left, right}` for hands and
  feet: the preset that matches now, or `null`.
- **`look.params`**: `makeup.controls: Array<{layer, key, label, type, min, max, default}>`. Ranges are
  assumed to be 0 to 1.
- **`hair.params`**: `default` on every groom and brow control, as `lashes.defaults` has.
- **`scene.params`**: the resolved `floor: boolean`. It is `null` until someone sets it.
- **`body.params`**: `step` and `decimals` on every control, and the same for `detail`. The UI picks
  them from the unit.
- **`catalog.list`**: `picture: string | null` (as `garments` and `looks` have) for `hairstyles`,
  `poses`, `eyes`, `skins` and `finishes`. And `presets` without a session: the first session has to be started
  before this can be asked, so `src/shell/session/sessions.ts` names the presets.

### Commands and events

- `session.save` is marked read only although it writes a file.
- `playback` in `Session.Get`, so that a page can show a running clip before Pose is opened.
- `state.changed.controls: string[]`: the ids the read commands use. Paths stop at three levels,
  so `look.groom.values` does not say which control changed. The UI compares two reads instead.
- Body and clothing edits cost 0.6 to 1.2 s each, so the character follows a drag at about one
  frame a second. The engine has a cheaper path for drags that the page hook does not offer yet.

- `recreate.status` does not say what a recreation was given. "Start again" and the photos of the first
  message come from this browser's memory (`rememberedInput`), so another browser has neither.
- `agent.list` does not mark a recreation as running while its maker answers later messages, so the top
  bar does not show that work.

### Serving

- `Files.Read` refuses the pictures a person gave (`agents/pictures`). The page shows its own small copies
  until it is loaded again, then only how many there were.

- A page served from elsewhere cannot connect: a browser cannot add an `Authorization` header to a
  WebSocket, and the daemon takes its cookie only from its own pages. That needs a short-lived ticket.
