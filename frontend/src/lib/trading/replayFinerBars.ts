/**
 * Which finer bars a replay forms its candles from, and when ones already
 * fetched can be used again.
 *
 * A replay plays forward from where it starts, so the finer bars it needs run
 * forward from the start candle. Counting them back from today instead left a
 * start older than one lookback with no finer bars at all: its candles landed
 * whole, and switched to forming step by step only once the replay reached the
 * last lookback, with nothing on screen saying so.
 */
import { type Bar, tryResolveInterval } from 'openalgo-charts'
import { ensureInterval } from '@/lib/chart/intervalRegistry'
import { lookbackDays } from './intervals'

/** A span of time in UTC seconds, both ends included. */
export interface FinerBarWindow {
  from: number
  to: number
}

/**
 * Seconds one bar of `interval` spans, approximately for calendar intervals
 * (a month counts 31 days), or 0 when the interval is not time based.
 */
export function periodSeconds(interval: string): number {
  const code = interval.trim()
  // Month, quarter and year codes resolve only once the app has registered them.
  const rule = ensureInterval(code) ? tryResolveInterval(code)?.bucketing : undefined
  if (rule?.mode === 'interval') return rule.seconds
  if (rule?.mode === 'calendar') {
    const days = rule.unit === 'year' ? 366 : rule.unit === 'quarter' ? 92 : 31
    return (rule.count ?? 1) * days * 86400
  }
  return 0
}

/**
 * The open of the candle a replay starting at `startTime` forms first: the
 * last one opened by then. Before every candle, the first one.
 */
export function replayStartBarTime(bars: readonly Bar[], startTime: number): number | null {
  let found: number | null = bars[0]?.time ?? null
  for (const bar of bars) {
    if (bar.time > startTime) break
    found = bar.time
  }
  return found
}

/**
 * The finer bars to fetch for a replay of `interval` whose first forming
 * candle opens at `startBarTime`: forward from it by the interval's usual
 * lookback, which keeps the request the size it always was, and never past
 * `now`.
 */
export function finerBarWindow(args: {
  startBarTime: number
  interval: string
  now: number
}): FinerBarWindow {
  const from = Math.min(args.startBarTime, args.now)
  return { from, to: Math.min(args.now, from + lookbackDays(args.interval) * 86400) }
}

/**
 * True when finer bars fetched for `held` still serve `wanted`. A window that
 * reaches the present goes stale as finer bars keep closing, so it serves only
 * until the next finer bar closes after the fetch.
 */
export function finerBarsCover(
  held: FinerBarWindow,
  wanted: FinerBarWindow,
  finerSeconds: number
): boolean {
  return held.from <= wanted.from && held.to + finerSeconds > wanted.to
}
