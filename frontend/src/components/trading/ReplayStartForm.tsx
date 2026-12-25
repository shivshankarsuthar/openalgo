import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { dateOnly } from '@/lib/trading/replayClock'
import { type ReplayStartChoice, replayStartFromInput } from '@/lib/trading/replayStart'

/** A native date field drawn as the app's 28px control. */
const INPUT =
  'h-7 rounded-md border border-edge bg-raised px-2 font-mono text-xs text-foreground tabular-nums outline-none focus-visible:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'

interface Props {
  /** The owner chart's interval: a daily or longer chart takes a date alone. */
  interval: string
  onChoose(choice: ReplayStartChoice): void
}

/**
 * Start a replay at a typed time, or at random, instead of clicking a bar.
 * The time is read in IST, the way the replay clock writes it.
 */
export function ReplayStartForm({ interval, onChoose }: Props) {
  const [value, setValue] = useState('')
  const dayOnly = dateOnly(interval)
  const time = replayStartFromInput(value, dayOnly)
  return (
    <span className="flex flex-wrap items-center justify-center gap-1">
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          if (time !== null) onChoose({ kind: 'time', time })
        }}
      >
        <span className="text-text-3">or start at</span>
        <input
          type={dayOnly ? 'date' : 'datetime-local'}
          aria-label="Replay start in IST"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className={INPUT}
        />
        <span className="text-text-3">IST</span>
        <Button type="submit" variant="outline" size="sm" disabled={time === null}>
          Go
        </Button>
      </form>
      <Button
        type="button"
        variant="outline"
        size="sm"
        title={
          dayOnly
            ? 'Start at a random bar'
            : 'Start at the open of a random day, with the day ahead'
        }
        onClick={() => onChoose({ kind: 'random' })}
      >
        Random
      </Button>
    </span>
  )
}
