# Web UI

[`apps/web`](../../apps/web) is the React app behind `exh ui`. The daemon serves its build at its
own origin, at `/`. A person uses it to watch and steer what an agent does, so both must see the
same thing: the UI keeps no state of its own about a character. It sends the same commands an agent
sends, over the `/v1/rpc` WebSocket, and reads again when the daemon says something changed. Parts
of this page follow ideas from [t3code](https://github.com/pingdotgg/t3code); see
[LICENSES.md](../../LICENSES.md#ideas-and-documentation). The app's
[README](../../apps/web/README.md) covers running it, its layout and the inspector controls.

## Where things are

| Folder | Holds |
| --- | --- |
| [`src/rpc`](../../apps/web/src/rpc) | `ExhClient`, the one connection; typed `invoke`, client errors, sign-in, file download |
| [`src/state`](../../apps/web/src/state) | Effect atoms: the runtime, events, command queries, the viewport, daemon status, toasts |
| [`src/forms`](../../apps/web/src/forms) | JSON Schema to fields, validation, the command runner the palette uses |
| [`src/shell`](../../apps/web/src/shell) | Top bar, section rail, palette, export dialog, session menu |
| [`src/components/ui`](../../apps/web/src/components/ui) | Primitives (shadcn on Base UI) |
| [`src/components/inspector`](../../apps/web/src/components/inspector) | The one control set every section is built from |
| [`src/components/<section>`](../../apps/web/src/components) | What is particular to Body, Face, Skin, Hair, Clothing, Pose and Scene |
| [`src/routes`](../../apps/web/src/routes) | TanStack file routes: `/` and `/s/$session/<section>` |
| [`src/fake`](../../apps/web/src/fake) | An in-page `ExhRpcs` with synthetic data, for `vp dev` only; a build refuses it |

## Changing the character

1. Call a command through `src/rpc` (`invoke`, or `useAction` and `useLiveEdit` in a section). If
   the UI needs something no command offers, add the command to `packages/contracts` and the
   daemon, so agents get it as well.
2. Do not update a query yourself. Nothing is optimistic: the daemon emits `state.changed` after
   the change, the queries of that session read again, and the old values stay on screen until
   then. The only value shown that the daemon has not confirmed is the one being dragged.
3. Remember undo. Each command is one step in the session's history. A drag sends its values
   with one coalesce key, so the whole gesture is one step, and keeps one request in flight.

Show the command a control runs where it helps (the palette and the export dialog print the `exh`
line). People copy it into their agent.

## Primitives and styles

Controls come from `components/ui`, and those exports own their look: pick a `variant` or `size`,
do not restyle one with `className`. A look that belongs to one section stays in that section's
components. Layout classes (width, flex, margin) belong on the parent.

Style with Tailwind classes in the component that renders the element. Global CSS in
[`index.css`](../../apps/web/src/index.css) is for theme variables and what classes cannot say.
`style` is for numbers known only at run time, such as the filled part of a slider. Effects are for
syncing with something outside React (the socket, the viewport's pointer and size);
nothing repaints continuously while the character is still.

## Long-lived components

The viewport and the inspector stay mounted for hours and receive many frames and events. Two
habits keep them correct and small in memory:

- Prefer ordinary functions over `useCallback`. A memoized function keeps everything from the
  render that made it alive, including frames. Memoize only a function that leaves the component,
  as a prop or an effect dependency.
- After an `await`, check that the session on screen is still the one you started with.

## Tests

Unit tests sit next to the code (`*.test.ts` in `src` and `vite`) and need neither a browser nor
a daemon: `vp run --filter @exhuman/web test`. `vp run test:ui` drives the built UI in Chrome
against a daemon of its own, at `/`, and skips without the assets or Chrome.
