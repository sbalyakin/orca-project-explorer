// Retries a call that Orca may refuse for a moment, such as a storage read while it limits panel requests.

/** Pauses before each retry: about 12 s in all, past Orca's 10 s window for panel requests. */
export const RETRY_DELAYS_MS = [250, 500, 1000, 2000, 4000, 4000]

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Orca refused the call because the plugin sent too many panel requests; other errors will not pass by waiting. */
export const isRateLimited = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 'rate_limited'

/** Calls `call`, then once more after each delay while Orca refuses it; rethrows any other error at once, and the last one. */
export async function retry<T>(call: () => Promise<T>, delays: readonly number[] = RETRY_DELAYS_MS, sleep = wait): Promise<T> {
  for (const delay of delays) {
    try {
      return await call()
    } catch (error) {
      if (!isRateLimited(error)) throw error
      await sleep(delay)
    }
  }
  return call()
}
