# Web UI

[`apps/web`](../../apps/web) is the React app behind `exh ui`. The daemon serves its build at its
own origin. A person uses it to watch and steer what an agent does, so both must see the same
thing: the UI keeps no state of its own about a character. It sends the same commands an agent
sends and redraws when the daemon says something changed. Parts of this page follow ideas from
[t3code](https://github.com/pingdotgg/t3code); see [LICENSES.md](../../LICENSES.md#ideas-and-documentation).

This page is about the current UI. The one that will replace it, [`apps/web-next`](../../apps/web-next/README.md)
(`exh ui --next`), talks to the daemon over the `/v1/rpc` WebSocket and has its own README.

## Where things are

| Folder | Holds |
| --- | --- |
| [`src/api`](../../apps/web/src/api) | Calls to `/v1`, the event stream, types taken from the server's command specs |
| [`src/lib`](../../apps/web/src/lib) | Code without React markup: the [query cache](../../apps/web/src/lib/query.ts), the router, CLI text |
| [`src/ui`](../../apps/web/src/ui) | Shared controls: buttons, dialogs, sliders, fields, sections, toasts |
| [`src/features`](../../apps/web/src/features) | One folder per part of the screen |
| [`src/styles`](../../apps/web/src/styles) | Plain CSS, one file per area, with the design tokens in [`tokens.css`](../../apps/web/src/styles/tokens.css) |

## Changing the character

1. Call a command through `src/api`. If the UI needs something no command offers, add a command
   spec, so agents get it as well.
2. Do not update the cache yourself. The daemon emits an event after the change and the affected
   queries load again; `useQuery` keeps showing the old data until then.
3. Remember undo. Each command is one step in the session's history, so a slider sends a value
   when it is released, or at a throttled rate, and never once per pixel.

Show the command a control runs where it helps (`src/lib/cli.ts` writes it). People copy it into
their agent.

## Controls and CSS

Use the controls in `src/ui` as they are. When a screen needs a different look, ask whether another
screen could want it: if so, it is a new variant of the control; if not, it is a class in that
feature's stylesheet. Spacing around a control belongs to the element that contains it. A plain
`<button>` is fine for things that are not buttons to the eye, such as a colour swatch or a row in
the history.

Colours, radii and type sizes come from the tokens. `style` is for numbers known only at run time,
such as the filled part of a slider.

## Long-lived components

`Viewport` and `Inspector` stay mounted for hours and receive many frames and events. Two habits keep
them correct and small in memory:

- Prefer ordinary functions over `useCallback`. A memoized function keeps everything from the
  render that made it alive, including images. Memoize only a function that leaves the component,
  as a prop or an effect dependency.
- After an `await`, check that the session on screen is still the one you started with.

## Tests

`apps/web/test` holds unit tests for `src/lib` and `src/api`; they need neither a browser nor a
daemon (`vp run --filter @exhuman/web test`). `vp run test:ui` drives the real UI in Chrome against
a daemon of its own, and skips without the assets or Chrome.
