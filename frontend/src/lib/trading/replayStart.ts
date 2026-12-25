/**
 * Choosing where a replay starts without the pointer: at a typed time, or at
 * random.
 *
 * Both answer the question a click on a bar does ("from here, what happens
 * next?"), so both land on a bar, and the replay opens with that bar as the
 * last one complete.
 */
import { type Bar, isNewZonedDay, zonedWallClockToUtcSeconds } from 'openalgo-charts'
import { formatBarStamp } from './replayClock'
import { periodSeconds } from './replayFinerBars'

export type ReplayStartChoice = { kind: 'time'; time: number } | { kind: 'random' }

/** `picked` when the replay is loading from the chosen bar; otherwise why not. */
export type ReplayStartOutcome =
  | 'picked'
  | 'before-history'
  | 'after-history'
  | 'too-short'
  | 'not-picking'

/** The replay clock's zone: a typed start is read the way the clock writes it. */
const REPLAY_ZONE = 'Asia/Kolkata'

/**
 * Bars a random start keeps on each side: history on the left for the usual
 * indicators to settle on, and something to replay on the right.
 */
const RANDOM_HISTORY_BARS = 50
const RANDOM_FUTURE_BARS = 20

/** Pages of older history fetched for a typed start before giving up. */
const MAX_HISTORY_PAGES = 10

/**
 * The bar a replay starting at `time` opens on: the last one complete by then,
 * so the bar after it is the first to form. Refused when no bar is complete
 * by then (older history is needed) or every bar is (nothing is left to play).
 */
export function replayStartIndexAt(
  bars: readonly Bar[],
  endTime: (bar: Bar, index: number) => number,
  time: number
): number | 'before-history' | 'after-history' {
  let found = -1
  for (let index = 0; index < bars.length; index++) {
    if (endTime(bars[index], index) > time) break
    found = index
  }
  if (found < 0) return 'before-history'
  if (found >= bars.length - 1) return 'after-history'
  return found
}

/**
 * A random start bar. With `sessionOpen` it is the last bar of a trading day,
 * so the replay opens on the next day's first bar with the whole day ahead.
 * Falls back to any bar when no day boundary lies in range.
 */
export function randomReplayStartIndex(
  bars: readonly Bar[],
  options: { sessionOpen: boolean; random: () => number }
): number | 'too-short' {
  const last = bars.length - 1
  if (last < 1) return 'too-short'
  let low = RANDOM_HISTORY_BARS
  let high = last - RANDOM_FUTURE_BARS
  if (high < low) {
    // Short history: anywhere that leaves at least one bar to play.
    low = 0
    high = last - 1
  }
  const range: number[] = []
  for (let index = low; index <= high; index++) range.push(index)
  const opens = options.sessionOpen
    ? range.filter((index) => isNewZonedDay(bars[index].time, bars[index + 1].time, REPLAY_ZONE))
    : []
  const choices = opens.length > 0 ? opens : range
  const pick = Math.floor(options.random() * choices.length)
  return choices[Math.min(choices.length - 1, Math.max(0, pick))]
}

/**
 * A typed start in UTC seconds, read in IST like the replay clock, or null
 * when it is not a valid date.
 *
 * A date alone means the replay opens on that day. It is read as the day's
 * last second: every candle stamped before the day is complete by then and
 * the day's own is not, whatever time of day the broker stamps its candles at.
 */
export function replayStartFromInput(value: string, dateOnly: boolean): number | null {
  const match = dateOnly
    ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    : /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = dateOnly ? 23 : Number(match[4])
  const minute = dateOnly ? 59 : Number(match[5])
  const second = dateOnly ? 59 : Number(match[6] ?? 0)
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return null
  // A day past the month's end would roll into the next month instead of failing.
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null
  const time = zonedWallClockToUtcSeconds(year, month, day, hour, minute, second, REPLAY_ZONE)
  return Number.isFinite(time) ? time : null
}

/**
 * How far before a typed start older history must reach: the bar before the
 * start has to be on the chart, and across a long holiday it is days earlier.
 */
export function historyMarginSeconds(interval: string): number {
  return Math.max(10 * 86400, 2 * periodSeconds(interval))
}

/** What a start that was not taken means to the trader, or null when it was. */
export function replayStartMessage(outcome: ReplayStartOutcome, chart: string): string | null {
  switch (outcome) {
    case 'after-history':
      return `That time is after the latest complete bar on ${chart}. Choose an earlier start.`
    case 'too-short':
      return `${chart} has too few bars for a random start. Load more history or pick a bar.`
    case 'before-history':
      return `That time is before the history on ${chart}. Choose a later start.`
    default:
      return null
  }
}

/** The page's replay controls, as the start flow needs them. */
export interface ReplayStartControls {
  phase(): 'idle' | 'picking' | 'loading' | 'active'
  ownerId(): string | null
  chooseStart(choice: ReplayStartChoice): ReplayStartOutcome
  /** Leave choosing; nothing is restored that was not already live. */
  stop(): void
  /** Begin choosing on `ownerId` again, with every check a toolbar press makes. */
  start(ownerId: string): void
}

/** The owner chart, as the start flow needs it. `TradingTerminal` is one. */
export interface ReplayStartPane {
  currentInterval(): string
  liveChart(): { primaryBars(): readonly Bar[] } | null
  loadHistoryBack(time: number): Promise<'loaded' | 'empty' | 'exhausted' | 'unavailable'>
}

/**
 * Take a start the trader chose without the pointer. A typed time before the
 * chart's history first loads the older history, which a chart only does while
 * it is live, so choosing is left and begun again around the load.
 *
 * Returns what to tell the trader, or null when the replay is loading from the
 * chosen bar or the trader has moved on.
 */
export async function chooseReplayStart(
  controls: ReplayStartControls,
  owner: { id: string; label: string; pane: ReplayStartPane },
  choice: ReplayStartChoice,
  onLoading: (loading: boolean) => void
): Promise<string | null> {
  const outcome = controls.chooseStart(choice)
  if (outcome !== 'before-history' || choice.kind !== 'time')
    return replayStartMessage(outcome, owner.label)
  controls.stop()
  const target = choice.time - historyMarginSeconds(owner.pane.currentInterval())
  onLoading(true)
  try {
    for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
      const first = owner.pane.liveChart()?.primaryBars()[0]?.time
      if (first !== undefined && first <= target) break
      if ((await owner.pane.loadHistoryBack(target)) !== 'loaded') break
    }
  } catch (error) {
    // The feed's own error carries protocol detail that is for the log, not a trader.
    console.error('[trading] replay start history', error)
    return `Older history for ${owner.label} could not load: the broker did not return older bars. Try again in a moment.`
  } finally {
    onLoading(false)
  }
  // Another replay, or a change to the chart, while history loaded is the trader moving on.
  if (controls.phase() !== 'idle') return null
  controls.start(owner.id)
  if (controls.phase() !== 'picking' || controls.ownerId() !== owner.id) return null
  const retry = controls.chooseStart(choice)
  if (retry !== 'before-history') return replayStartMessage(retry, owner.label)
  const first = owner.pane.liveChart()?.primaryBars()[0]?.time
  const from = formatBarStamp(first, owner.pane.currentInterval())
  return from
    ? `History for ${owner.label} at this interval starts on ${from}. Choose a later start.`
    : replayStartMessage(retry, owner.label)
}
