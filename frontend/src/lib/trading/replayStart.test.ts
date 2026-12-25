import { type Bar, zonedWallClockToUtcSeconds } from 'openalgo-charts'
import { describe, expect, it, vi } from 'vitest'
import {
  chooseReplayStart,
  historyMarginSeconds,
  type ReplayStartChoice,
  type ReplayStartControls,
  type ReplayStartOutcome,
  type ReplayStartPane,
  randomReplayStartIndex,
  replayStartFromInput,
  replayStartIndexAt,
  replayStartMessage,
} from './replayStart'

const DAY = 86400
const IST = 'Asia/Kolkata'
const bar = (time: number): Bar => ({ time, open: 1, high: 1, low: 1, close: 1 })
const ist = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) =>
  zonedWallClockToUtcSeconds(y, mo, d, h, mi, s, IST)

describe('replayStartIndexAt', () => {
  const bars = [bar(0), bar(60), bar(120), bar(180)]
  const endTime = (b: Bar) => b.time + 60

  it('opens on the last bar complete by the typed time', () => {
    expect(replayStartIndexAt(bars, endTime, 120)).toBe(1)
    expect(replayStartIndexAt(bars, endTime, 179)).toBe(1)
    expect(replayStartIndexAt(bars, endTime, 180)).toBe(2)
  })

  it('needs older history when no bar is complete by then', () => {
    expect(replayStartIndexAt(bars, endTime, 59)).toBe('before-history')
    expect(replayStartIndexAt([], endTime, 59)).toBe('before-history')
  })

  it('has nothing to play when every bar is complete by then', () => {
    expect(replayStartIndexAt(bars, endTime, 240)).toBe('after-history')
  })
})

describe('randomReplayStartIndex', () => {
  const minuteBars = (count: number) => Array.from({ length: count }, (_, i) => bar(i * 60))

  it('keeps fifty bars of history and twenty to play', () => {
    const bars = minuteBars(200)
    expect(randomReplayStartIndex(bars, { sessionOpen: false, random: () => 0 })).toBe(50)
    expect(randomReplayStartIndex(bars, { sessionOpen: false, random: () => 0.999999 })).toBe(179)
  })

  it('uses any bar that leaves one to play on a short chart', () => {
    const bars = minuteBars(10)
    expect(randomReplayStartIndex(bars, { sessionOpen: false, random: () => 0 })).toBe(0)
    expect(randomReplayStartIndex(bars, { sessionOpen: false, random: () => 0.999999 })).toBe(8)
  })

  it('opens on a new trading day when the chart is intraday', () => {
    // Four days of 75 five-minute bars from 09:15 IST: the last bar of a day is 74, 149, 224.
    const bars: Bar[] = []
    for (let day = 0; day < 4; day++)
      for (let i = 0; i < 75; i++) bars.push(bar(ist(2026, 3, 2 + day, 9, 15) + i * 300))
    const lastOfDay = [74, 149, 224]
    for (const random of [0, 0.5, 0.999999])
      expect(lastOfDay).toContain(
        randomReplayStartIndex(bars, { sessionOpen: true, random: () => random })
      )
    expect(randomReplayStartIndex(bars, { sessionOpen: true, random: () => 0 })).toBe(74)
  })

  it('falls back to any bar when no day boundary is in range', () => {
    const bars = minuteBars(200)
    expect(randomReplayStartIndex(bars, { sessionOpen: true, random: () => 0 })).toBe(50)
  })

  it('refuses a chart with fewer than two bars', () => {
    expect(randomReplayStartIndex([bar(0)], { sessionOpen: false, random: () => 0 })).toBe(
      'too-short'
    )
    expect(randomReplayStartIndex([], { sessionOpen: false, random: () => 0 })).toBe('too-short')
  })
})

describe('replayStartFromInput', () => {
  it('reads a date and time in IST', () => {
    expect(replayStartFromInput('2026-03-04T10:30', false)).toBe(ist(2026, 3, 4, 10, 30))
    expect(replayStartFromInput('2026-03-04T10:30:15', false)).toBe(ist(2026, 3, 4, 10, 30, 15))
    // 10:30 IST is 05:00 UTC.
    expect(replayStartFromInput('2026-03-04T10:30', false)).toBe(Date.UTC(2026, 2, 4, 5, 0) / 1000)
  })

  it('reads a date alone as the last second of that day in IST', () => {
    expect(replayStartFromInput('2026-03-04', true)).toBe(ist(2026, 3, 4, 23, 59, 59))
  })

  it('refuses a value that is not a real date', () => {
    expect(replayStartFromInput('', false)).toBeNull()
    expect(replayStartFromInput('2026-02-30T10:00', false)).toBeNull()
    expect(replayStartFromInput('2026-13-01', true)).toBeNull()
    expect(replayStartFromInput('2026-03-04T24:00', false)).toBeNull()
    expect(replayStartFromInput('2026-03-04', false)).toBeNull()
    expect(replayStartFromInput('2026-03-04T10:30', true)).toBeNull()
  })

  it('accepts the last day of February in a leap year only', () => {
    expect(replayStartFromInput('2028-02-29', true)).toBe(ist(2028, 2, 29, 23, 59, 59))
    expect(replayStartFromInput('2026-02-29', true)).toBeNull()
  })
})

describe('historyMarginSeconds', () => {
  it('reaches back at least ten days, or two bars of a long interval', () => {
    expect(historyMarginSeconds('5m')).toBe(10 * DAY)
    expect(historyMarginSeconds('W')).toBe(14 * DAY)
    expect(historyMarginSeconds('M')).toBe(62 * DAY)
  })
})

describe('replayStartMessage', () => {
  it('names the chart and the next step for each refusal', () => {
    expect(replayStartMessage('after-history', 'NIFTY')).toBe(
      'That time is after the latest complete bar on NIFTY. Choose an earlier start.'
    )
    expect(replayStartMessage('too-short', 'NIFTY')).toMatch(/^NIFTY has too few bars/)
    expect(replayStartMessage('before-history', 'NIFTY')).toMatch(/Choose a later start\.$/)
    expect(replayStartMessage('picked', 'NIFTY')).toBeNull()
    expect(replayStartMessage('not-picking', 'NIFTY')).toBeNull()
  })
})

/** A page and chart where a typed start lands only once history reaches it. */
function harness(options: {
  firstBar: number
  pages: number[]
  load?: () => Promise<'loaded' | 'empty' | 'exhausted' | 'unavailable'>
}) {
  let phase: ReturnType<ReplayStartControls['phase']> = 'picking'
  let first = options.firstBar
  const pages = [...options.pages]
  const pane: ReplayStartPane = {
    currentInterval: () => '5m',
    liveChart: () => ({ primaryBars: () => [bar(first)] }),
    loadHistoryBack: vi.fn(
      options.load ??
        (async () => {
          const next = pages.shift()
          if (next === undefined) return 'exhausted' as const
          first = next
          return 'loaded' as const
        })
    ),
  }
  const controls = {
    phase: () => phase,
    ownerId: () => (phase === 'idle' ? null : 'a'),
    chooseStart: vi.fn((choice: ReplayStartChoice): ReplayStartOutcome => {
      if (phase !== 'picking') return 'not-picking'
      if (choice.kind === 'time' && choice.time < first + 300) return 'before-history'
      phase = 'loading'
      return 'picked'
    }),
    stop: vi.fn(() => {
      phase = 'idle'
    }),
    start: vi.fn(() => {
      phase = 'picking'
    }),
  } satisfies ReplayStartControls
  return { controls, pane, phase: () => phase }
}

describe('chooseReplayStart', () => {
  const T = 1_800_000_000
  const loading = () => vi.fn<(on: boolean) => void>()

  it('commits a start inside the loaded history without loading more', async () => {
    const { controls, pane, phase } = harness({ firstBar: T - 30 * DAY, pages: [] })
    const onLoading = loading()
    const message = await chooseReplayStart(
      controls,
      { id: 'a', label: 'NIFTY', pane },
      { kind: 'time', time: T - DAY },
      onLoading
    )
    expect(message).toBeNull()
    expect(phase()).toBe('loading')
    expect(pane.loadHistoryBack).not.toHaveBeenCalled()
    expect(onLoading).not.toHaveBeenCalled()
  })

  it('loads older history page by page, then starts choosing again and commits', async () => {
    const start = T - 100 * DAY
    const { controls, pane, phase } = harness({
      firstBar: T - 30 * DAY,
      pages: [T - 60 * DAY, T - 90 * DAY, T - 120 * DAY],
    })
    const onLoading = loading()
    const message = await chooseReplayStart(
      controls,
      { id: 'a', label: 'NIFTY', pane },
      { kind: 'time', time: start },
      onLoading
    )
    expect(message).toBeNull()
    expect(pane.loadHistoryBack).toHaveBeenCalledTimes(3)
    expect(pane.loadHistoryBack).toHaveBeenCalledWith(start - 10 * DAY)
    expect(controls.stop).toHaveBeenCalledOnce()
    expect(controls.start).toHaveBeenCalledWith('a')
    expect(onLoading.mock.calls).toEqual([[true], [false]])
    expect(phase()).toBe('loading')
  })

  it('says where history starts when the broker has none older', async () => {
    const start = T - 400 * DAY
    const oldest = ist(2026, 1, 5, 9, 15)
    const { controls, pane, phase } = harness({ firstBar: T - 30 * DAY, pages: [oldest] })
    const message = await chooseReplayStart(
      controls,
      { id: 'a', label: 'NIFTY', pane },
      { kind: 'time', time: start },
      loading()
    )
    expect(message).toBe(
      'History for NIFTY at this interval starts on 05 Jan 2026 09:15 IST. Choose a later start.'
    )
    expect(phase()).toBe('picking')
  })

  it('reports a failed load in trader terms and leaves the replay closed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { controls, pane, phase } = harness({
      firstBar: T - 30 * DAY,
      pages: [],
      load: () => Promise.reject(new Error('fetch failed: 502')),
    })
    const onLoading = loading()
    const message = await chooseReplayStart(
      controls,
      { id: 'a', label: 'NIFTY', pane },
      { kind: 'time', time: T - 100 * DAY },
      onLoading
    )
    expect(message).toBe(
      'Older history for NIFTY could not load: the broker did not return older bars. Try again in a moment.'
    )
    expect(message).not.toMatch(/502|fetch/)
    expect(onLoading.mock.calls).toEqual([[true], [false]])
    expect(controls.start).not.toHaveBeenCalled()
    expect(phase()).toBe('idle')
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })

  it('does not start again when the trader opened another replay while history loaded', async () => {
    const { controls, pane } = harness({
      firstBar: T - 30 * DAY,
      pages: [T - 60 * DAY],
    })
    vi.mocked(pane.loadHistoryBack).mockImplementation(async () => {
      controls.start()
      return 'loaded'
    })
    const message = await chooseReplayStart(
      controls,
      { id: 'a', label: 'NIFTY', pane },
      { kind: 'time', time: T - 40 * DAY },
      loading()
    )
    expect(message).toBeNull()
    expect(controls.chooseStart).toHaveBeenCalledOnce()
  })

  it('passes a random start straight through and explains a refusal', async () => {
    const { controls, pane } = harness({ firstBar: T, pages: [] })
    controls.chooseStart.mockReturnValueOnce('too-short')
    const message = await chooseReplayStart(
      controls,
      { id: 'a', label: 'NIFTY', pane },
      { kind: 'random' },
      loading()
    )
    expect(message).toMatch(/^NIFTY has too few bars/)
    expect(pane.loadHistoryBack).not.toHaveBeenCalled()
  })
})
