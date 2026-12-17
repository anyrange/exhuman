// @ts-nocheck -- phase-1 untyped; remove when typed (batch F-B)
// Seconds for time-based surface effects. The exhuman headless layer replaces it
// under ?qa so a render never depends on how long the page has been running.
export let seconds = () => performance.now() * 0.001
export function setClock(fn) {
  seconds = fn
}
