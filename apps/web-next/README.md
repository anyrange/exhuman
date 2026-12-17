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

The Clothing library draws each garment. To show pictures instead, build with `VITE_EXH_THUMBS_URL`
set to a folder of `<garment id>.webp` files (`<type>.webp` for garments without a slot). A picture
that does not load falls back to its drawing.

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
    dock/ viewport/ common/ ui/
  routes/       TanStack file routes: /, /s/$session/{body,face,look,hair,clothing,pose,scene},
                and /s/$session/$section for anything without its own page
```

Each route is its own chunk. The palette, the export dialog, the session dialogs and the command
forms load when they are first opened.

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

**`pose.params`**, a new read command. Pose reads `state.get` at the root and decodes the project
JSON, which ties the UI to its layout. Ranges and presets come from constants in the contract.

```ts
{
  pose: string;                       // id from catalog.list poses
  amount: number;                     // 0..100
  correctives: boolean;
  joints: Array<{
    id: string; label: string; side: "left" | "right" | null;
    rotation: [number, number, number];      // degrees
    translation: [number, number, number];   // centimetres, as pose.joint takes them
    common: boolean;                          // on the figure, or only by name
  }>;
  hands: DigitParams;
  feet: DigitParams;
  clip: { id: string; time: number; seconds: number; playing: boolean } | null;
}

type DigitParams = {
  pose: Array<DigitControl>;
  shape: Array<DigitControl>;         // src/components/digits/shapes.ts restates these 305
  presets: Array<{ id: string; label: string; values: Record<string, number> }>;
  preset: { left: string | null; right: string | null };   // the one that matches now
};

type DigitControl = {
  key: string; label: string; group: string; unit: string;
  min: number; max: number; step: number;
  left: number; right: number;
};
```

**`look.params`**

- `eyes: { left: Fields; right: Fields }`. It reports one eye, so an edit to the other is invisible.
- `eyes.preset: { left: number | null; right: number | null }` and `skin.finish: string | null`:
  what is applied, or `null` once it was changed. The UI searches the undo history for this, and
  loses it when the history is cleared.
- `default: number | string` on every control. The UI resets to the value it read first.
- `makeup.controls: Array<{ layer, key, label, type, min, max, default }>`. Ranges are assumed to
  be 0 to 1.

**`hair.params`**

- `lashes.dye: string | null` as `#rrggbb`. The UI reads `look.creatorLashes.DyeColor` from the
  state and converts it from linear light.
- `default` on every groom, brow and lash control.

**`scene.params`**

- `default: number` on every control, plus the resolved `floor: boolean` and the mood's own
  gradient. `floor` and `backdrop` are `null` until they are set, and the UI keeps a copy of the
  defaults and of each mood's colors.

**`body.params`**

- `step` and `decimals` on every control, and the same for `detail`. The UI picks them from the
  unit.

**`catalog.list`**

- `looks[].picture` and `garments[].picture`: `{ path: string; width: number; height: number }` or
  `null`, with the same for `hairstyles`, `poses`, `eyes`, `skins` and `finishes`.
- `presets` without a session. The first session has to be started before this can be asked, so
  `src/shell/session/sessions.ts` names the presets.

### Commands

- `hair.groom` needs a way to drop a zone override: `clear: ["length"]` or a `null` value next to
  `zone`. A zone can only be overwritten now.
- `hair.color` needs `rootColor: null` to go back to no root color.
- `pose.joint` should say that `mirror` applies to `rotation` only, or apply it to `translation`.
- `session.save` should create the folder it is given, and say `replaced: boolean`. It overwrites
  without a word and is marked read only although it writes.
- `session.open` with a `path` should say which file extensions it reads. The UI suggests
  `<home>/<session>.exhuman`.

### Events and state

- Clip state should survive a reload: `pose.params.clip`, and `playback` in `Session.Get`.
- `animation.play` and `animation.stop` should send `{ type: "playback.changed"; session; clip }`
  with the clip state above. They are not journaled, so the UI follows the `command` events it
  happens to see and knows nothing about a clip that started before the page opened.
- `snapshot.deleted` and `snapshot.restored` next to `snapshot.created`, so that the UI does not
  infer them from the `command` event.
- `state.changed.controls: string[]`: the ids the read commands use. Paths stop at three levels,
  so `look.groom.values` does not say which control changed. The UI compares two reads instead.

### Contract

- `GlbSummary` is untyped JSON. Wanted:
  `{ meshes: number; skins: number; joints: number[]; materials: number; animations: number }`.

### Serving

- Thumbnails over HTTP from the daemon, such as `GET /v1/thumbs/<kind>/<id>.webp`, with an ETag and
  a 404 when an asset is not installed. `VITE_EXH_THUMBS_URL` is the stopgap.
- Authentication on `/v1/rpc`. The HTTP API checks `Host` and `Origin` and gives the page it serves
  a cookie. The socket needs the same checks on its upgrade request. A browser cannot add an
  `Authorization` header to a WebSocket, so a page served from elsewhere needs a short-lived ticket
  in the URL. The client sends neither today.
