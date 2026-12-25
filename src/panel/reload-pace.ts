// Decides when a host event reloads the tree. Pure: no DOM.

/** The read after the last event of a burst: Orca may send an event before its own lists change. */
export const QUIET_MS = 300
/** The least pause before a read at once, so a stream of events stays far from Orca's 120 panel requests per 10 s. */
export const LEAD_MS = 1000

type Later = (run: () => void, ms: number) => () => void
const timeout: Later = (run, ms) => {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

/**
 * `reload` at once for the first event, about once per `LEAD_MS` while events keep coming, and once more when they stop.
 * A hidden panel gets only that last one: nobody sees the earlier ones. `early` is false for the last one.
 */
export function reloadPace(reload: (early: boolean) => void, visible: () => boolean, now: () => number = () => performance.now(), later: Later = timeout): () => void {
  let last = -Infinity
  let cancel = (): void => {}
  const run = (early: boolean): void => {
    last = now()
    reload(early)
  }
  return () => {
    cancel()
    cancel = later(() => run(false), QUIET_MS)
    if (visible() && now() - last >= LEAD_MS) run(true)
  }
}
