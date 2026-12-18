// Seconds for time-based surface effects. The exhuman headless layer replaces it
// under ?qa so a render never depends on how long the page has been running.
export let seconds = (): number => performance.now() * 0.001
export function setClock(fn: () => number): void {
  seconds = fn
}
