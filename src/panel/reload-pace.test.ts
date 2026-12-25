import { assert, test } from 'orca/testing'
import { reloadPace } from './reload-pace'

/** Sends events at the given times and answers when the reloads ran, and which of them were early. */
function reloadsOf(events: readonly number[], visible = true): { at: number; early: boolean }[] {
  let clock = 0
  let timers: { at: number; run: () => void }[] = []
  const reloads: { at: number; early: boolean }[] = []
  const event = reloadPace((early) => reloads.push({ at: clock, early }), () => visible, () => clock, (run, ms) => {
    const timer = { at: clock + ms, run }
    timers.push(timer)
    return () => void (timers = timers.filter((other) => other !== timer))
  })
  const passTo = (time: number): void => {
    for (;;) {
      const next = timers.filter(({ at }) => at <= time).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      timers = timers.filter((other) => other !== next)
      clock = next.at
      next.run()
    }
    clock = time
  }
  for (const time of events) {
    passTo(time)
    event()
  }
  passTo(Infinity)
  return reloads
}

const reloadsAt = (events: readonly number[], visible?: boolean): number[] => reloadsOf(events, visible).map(({ at }) => at)

test('one event reloads at once and again when Orca has settled', () => {
  assert.deepEqual(reloadsOf([0]), [{ at: 0, early: true }, { at: 300, early: false }])
})

test('a stream of events does not hold the reload back', () => {
  assert.deepEqual(reloadsAt([0, 200, 400, 600, 800, 1000, 1200]), [0, 1000, 1500])
})

test('events just over the quiet time apart cause no extra reloads', () => {
  assert.deepEqual(reloadsAt([0, 310, 620, 930, 1240]), [0, 300, 610, 920, 1230, 1540])
})

test('a hidden panel reloads only when the events stop', () => {
  assert.deepEqual(reloadsAt([0, 200, 400, 1600], false), [700, 1900])
})
