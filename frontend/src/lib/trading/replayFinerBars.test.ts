import type { Bar } from 'openalgo-charts'
import { describe, expect, it } from 'vitest'
import {
  finerBarsCover,
  finerBarWindow,
  periodSeconds,
  replayStartBarTime,
} from './replayFinerBars'

const DAY = 86400
const bar = (time: number): Bar => ({ time, open: 1, high: 1, low: 1, close: 1 })

describe('periodSeconds', () => {
  it('reads fixed intervals in seconds', () => {
    expect(periodSeconds('1m')).toBe(60)
    expect(periodSeconds('5m')).toBe(300)
    expect(periodSeconds('1h')).toBe(3600)
    expect(periodSeconds('D')).toBe(DAY)
    expect(periodSeconds('W')).toBe(7 * DAY)
  })

  it('counts a calendar period at its longest, registering the code first', () => {
    expect(periodSeconds('M')).toBe(31 * DAY)
    expect(periodSeconds('3M')).toBe(93 * DAY)
    expect(periodSeconds('Q')).toBe(92 * DAY)
    expect(periodSeconds('Y')).toBe(366 * DAY)
  })

  it('is zero for a code that is not time based or not known', () => {
    expect(periodSeconds('not-an-interval')).toBe(0)
    expect(periodSeconds('')).toBe(0)
  })
})

describe('replayStartBarTime', () => {
  const bars = [bar(100), bar(200), bar(300)]

  it('is the last bar opened by the start', () => {
    expect(replayStartBarTime(bars, 250)).toBe(200)
    expect(replayStartBarTime(bars, 300)).toBe(300)
    expect(replayStartBarTime(bars, 9999)).toBe(300)
  })

  it('is the first bar for a start before every bar, and null without bars', () => {
    expect(replayStartBarTime(bars, 50)).toBe(100)
    expect(replayStartBarTime([], 50)).toBeNull()
  })
})

describe('finerBarWindow', () => {
  const now = 1_800_000_000

  it('runs forward from the start candle by the chart interval lookback', () => {
    const start = now - 400 * DAY
    // A 5 minute chart looks back 30 days, so its finer bars span 30 days from the start.
    expect(finerBarWindow({ startBarTime: start, interval: '5m', now })).toEqual({
      from: start,
      to: start + 30 * DAY,
    })
  })

  it('stops at now for a recent start', () => {
    const start = now - 3 * DAY
    expect(finerBarWindow({ startBarTime: start, interval: '5m', now })).toEqual({
      from: start,
      to: now,
    })
  })

  it('never starts after now', () => {
    expect(finerBarWindow({ startBarTime: now + DAY, interval: '5m', now })).toEqual({
      from: now,
      to: now,
    })
  })
})

describe('finerBarsCover', () => {
  it('serves a window inside the one already fetched', () => {
    expect(finerBarsCover({ from: 100, to: 1000 }, { from: 200, to: 900 }, 60)).toBe(true)
  })

  it('does not serve a start older than the fetched window', () => {
    expect(finerBarsCover({ from: 100, to: 1000 }, { from: 50, to: 900 }, 60)).toBe(false)
  })

  it('goes stale once the next finer bar after the fetch has closed', () => {
    const held = { from: 100, to: 1000 }
    expect(finerBarsCover(held, { from: 100, to: 1059 }, 60)).toBe(true)
    expect(finerBarsCover(held, { from: 100, to: 1060 }, 60)).toBe(false)
  })
})
