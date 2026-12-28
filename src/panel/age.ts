/** Compact "now / 5m / 3h / 2d" label, the same steps as Orca's `formatShortTimeAgo`. A future time counts as now. */
export function shortAge(ts: number, now: number): string {
  const delta = now - ts
  if (delta < 60_000) return 'now'
  const minutes = Math.floor(delta / 60_000)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

/** What the cache timer shows: nothing until the last minute, then the countdown, then the mark of a cache that ran out. */
export function cacheClock(endsAt: number, now: number): { state: 'hidden' | 'soon' | 'expired'; text: string } {
  const seconds = Math.ceil((endsAt - now) / 1000)
  if (seconds > 60) return { state: 'hidden', text: '' }
  if (seconds <= 0) return { state: 'expired', text: '' }
  return { state: 'soon', text: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }
}

/** Tooltip age label: "just now", "5m ago", "13h ago", "2d ago". */
export function longAge(ts: number, now: number): string {
  const short = shortAge(ts, now)
  return short === 'now' ? 'just now' : `${short} ago`
}
