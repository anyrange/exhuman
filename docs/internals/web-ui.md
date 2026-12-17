# Web UI

Adapted from t3code's [Web UI](https://github.com/pingdotgg/t3code/blob/main/docs/internals/10_web-ui.md)
guide (MIT, © T3 Tools Inc.) for [`apps/web`](../../apps/web), a React app that the daemon serves
at its own origin. It is a thin client: every change goes through a daemon command, and the
session on the daemon is the single source of truth.

## Layout

- [`src/api`](../../apps/web/src/api): HTTP calls, the command spec types and the daemon event
  stream (SSE).
- [`src/lib`](../../apps/web/src/lib): framework-free helpers. [`query.ts`](../../apps/web/src/lib/query.ts)
  is the server-state cache.
- [`src/ui`](../../apps/web/src/ui): primitives (`Button`, `Dialog`, `Fields`, `Section`, `Slider`,
  toasts).
- [`src/features`](../../apps/web/src/features): one folder per area (sessions, viewport,
  inspector, history, activity, palette, status).
- [`src/styles`](../../apps/web/src/styles): plain CSS. [`tokens.css`](../../apps/web/src/styles/tokens.css)
  holds the design tokens.

## Primitives

Controls come from `src/ui`, and those exports own their look. Pick a `variant` or `size`; do not
restyle one with `className`. If none fits and the look is a generic concept, add a variant to the
component. A look that belongs to one feature stays in that feature's component. Layout (width,
flex, margin, position) belongs on the parent.

Don't style a raw `<button>`, `<input>` or `<select>` to look like a control a primitive provides.
Raw elements are right when the element isn't that control: semantic rows, tabs, swatches, the
viewport surface.

## Styles

- Styles live in the stylesheet for their area and use the tokens; no hard-coded colours or sizes
  that a token covers.
- No `style={{...}}` for static values. Values computed at runtime are fine: a slider's fill, a
  colour swatch.
- Compose or extend a component instead of copying its markup and classes. When a call site repeats
  a treatment another one already uses, make it a variant or a slot on the shared component.

## Server state

Read daemon data with `useQuery` from `lib/query.ts`. Queries are keyed, deduplicated while in
flight and keep their data while refetching. Daemon events invalidate them; never patch cached
data by hand after a command. A command that changes a session is one undo step on the daemon, so
a slider drag sends its value on release (or throttled) and the daemon records one step.

## Handlers in large components

V8 gives every closure created in one render a single shared scope. A memoized handler keeps the
scope of the render that created it, and that scope holds the other memoized values of that render.
When handlers in one component change at different times, old renders stay in memory for as long as
the component is mounted.

In large, long-lived components such as `Viewport` and `Inspector`, write handlers as plain
functions. Memoize only where they leave the component (props, effect dependencies), and keep calls
inside the component on the plain function, so work that resumes after an `await` still acts on the
render it started in.

## Tests

Unit tests in `apps/web/test` run with `vp test` in a Node environment and need no daemon. The
browser smoke test is `vp run test:ui`; it starts a daemon with its own `EXH_HOME` and skips when
the assets or Chrome are missing.
