import type { Bar, ReplayState } from 'openalgo-charts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkspaceReplaySnapshot } from '@/lib/trading/workspaceReplay'
import { act, cleanup, fireEvent, render, screen } from '@/test/test-utils'
import { WorkspaceReplayBar } from './WorkspaceReplayBar'

afterEach(cleanup)
const callbacks = () => ({
  onScopeChange: vi.fn(),
  onPlay: vi.fn(),
  onPause: vi.fn(),
  onStep: vi.fn(),
  onStepBack: vi.fn(),
  onSeek: vi.fn(),
  onStop: vi.fn(),
})
const picking: WorkspaceReplaySnapshot = {
  phase: 'picking',
  scope: 'focused',
  ownerId: 'left',
  state: null,
}

describe('workspace replay transport', () => {
  it('moves the single transport into the fullscreen chart and restores it on exit', () => {
    const fullscreen = document.createElement('section')
    document.body.append(fullscreen)
    const view = render(
      <WorkspaceReplayBar snapshot={picking} ownerLabel="Chart 1" {...callbacks()} />
    )
    try {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: fullscreen,
      })
      fireEvent(document, new Event('fullscreenchange'))
      expect(fullscreen.querySelector('[aria-label="Workspace replay"]')).not.toBeNull()
      expect(view.container).toBeEmptyDOMElement()
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
      fireEvent(document, new Event('fullscreenchange'))
      expect(fullscreen).toBeEmptyDOMElement()
      expect(screen.getAllByRole('region', { name: 'Workspace replay' })).toHaveLength(1)
    } finally {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
      fullscreen.remove()
    }
  })

  it('keeps the captured owner visible and offers cancellation while selecting and loading', () => {
    const handlers = callbacks()
    const view = render(
      <WorkspaceReplayBar snapshot={picking} ownerLabel="Chart 1" {...handlers} />
    )
    expect(screen.getByText('Select a bar on Chart 1')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Replay scope'), { target: { value: 'all' } })
    expect(handlers.onScopeChange).toHaveBeenCalledWith('all')
    view.rerender(
      <WorkspaceReplayBar
        snapshot={{ ...picking, phase: 'loading' }}
        ownerLabel="Chart 1"
        {...handlers}
      />
    )
    expect(screen.getByText('Loading replay history')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel replay' }))
    expect(handlers.onStop).toHaveBeenCalledOnce()
  })

  it('routes the shared observation transport and exposes errors after replay stops', () => {
    const handlers = callbacks()
    const snapshot: WorkspaceReplaySnapshot = {
      ...picking,
      phase: 'active',
      state: {
        active: true,
        destroyed: false,
        scope: 'focused',
        focusedId: 'left',
        time: 100,
        index: 1,
        total: 4,
        playing: false,
        speed: 1,
        members: [],
      },
    }
    const view = render(
      <WorkspaceReplayBar snapshot={snapshot} ownerLabel="Chart 1" {...handlers} />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next observation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Previous observation' }))
    fireEvent.change(screen.getByLabelText('Replay position'), { target: { value: '2' } })
    expect(handlers.onPlay).toHaveBeenCalledOnce()
    expect(handlers.onStep).toHaveBeenCalledOnce()
    expect(handlers.onStepBack).toHaveBeenCalledOnce()
    expect(handlers.onSeek).toHaveBeenCalledExactlyOnceWith(2)
    view.rerender(
      <WorkspaceReplayBar
        snapshot={{ ...picking, phase: 'idle', ownerId: null }}
        error="No replay history"
        {...handlers}
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('No replay history')
  })
})

// 1 Oct 2026 10:15 IST.
const T = Date.UTC(2026, 9, 1, 4, 45) / 1000
const member = (patch: Partial<ReplayState> = {}): ReplayState => ({
  index: 1,
  total: 4,
  playing: false,
  speed: 1,
  bar: { time: T, open: 1, high: 2, low: 0, close: 1 } as Bar,
  subIndex: 0,
  subSteps: 1,
  simulated: false,
  ...patch,
})
const active = (state: ReplayState): WorkspaceReplaySnapshot => ({
  ...picking,
  phase: 'active',
  state: {
    active: true,
    destroyed: false,
    scope: 'focused',
    focusedId: 'left',
    time: T + 300,
    index: 1,
    total: 4,
    playing: false,
    speed: 1,
    members: [{ id: 'left', active: true, state }],
  },
})

describe('replay readouts', () => {
  it('shows the playhead bar in IST, without a sub-step or a note on a whole-bar replay', () => {
    const view = render(
      <WorkspaceReplayBar snapshot={active(member())} interval="5m" {...callbacks()} />
    )
    expect(view.container.querySelector('[data-replay-clock]')).toHaveTextContent(
      '01 Oct 2026 10:15 IST'
    )
    expect(view.container.querySelector('[data-replay-substep]')).toBeNull()
    expect(screen.queryByText('Simulated')).toBeNull()
  })

  it('shows the step of a forming bar, and says when its prices are simulated', () => {
    const view = render(
      <WorkspaceReplayBar
        snapshot={active(member({ subIndex: 2, subSteps: 5, simulated: true }))}
        interval="5m"
        {...callbacks()}
      />
    )
    expect(view.container.querySelector('[data-replay-substep]')).toHaveTextContent('3/5')
    expect(screen.getByText('Simulated')).toBeVisible()
  })

  it('names the start bar under the pointer while one is chosen', () => {
    let time: number | null = T
    const listeners = new Set<() => void>()
    const pick = {
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      time: () => time,
    }
    const view = render(
      <WorkspaceReplayBar
        snapshot={picking}
        ownerLabel="Chart 1"
        interval="D"
        pick={pick}
        {...callbacks()}
      />
    )
    expect(view.container.querySelector('[data-replay-picked]')).toHaveTextContent(
      'Start: 01 Oct 2026'
    )
    act(() => {
      time = T + 86400
      for (const listener of listeners) listener()
    })
    expect(view.container.querySelector('[data-replay-picked]')).toHaveTextContent(
      'Start: 02 Oct 2026'
    )
  })
})

describe('replay start and end of history', () => {
  const atIndex = (index: number, playing = false): WorkspaceReplaySnapshot => {
    const snapshot = active(member({ index, playing }))
    return { ...snapshot, state: snapshot.state && { ...snapshot.state, index, playing } }
  }

  it('says when the loaded history has run out and plays it again from the start', () => {
    const handlers = callbacks()
    const onRestart = vi.fn()
    const view = render(
      <WorkspaceReplayBar snapshot={atIndex(2)} onRestart={onRestart} {...handlers} />
    )
    expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled()
    expect(screen.queryByText('End of loaded history')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Replay again' })).toBeNull()
    view.rerender(<WorkspaceReplayBar snapshot={atIndex(3)} onRestart={onRestart} {...handlers} />)
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled()
    expect(screen.getByText('End of loaded history')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Replay again' }))
    expect(onRestart).toHaveBeenCalledOnce()
    expect(handlers.onPlay).not.toHaveBeenCalled()
  })

  it('keeps Pause usable on the last bar while playback is still running', () => {
    const handlers = callbacks()
    render(<WorkspaceReplayBar snapshot={atIndex(3, true)} {...handlers} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    expect(handlers.onPause).toHaveBeenCalledOnce()
  })

  it('starts at a typed date and time read in IST', () => {
    const onChooseStart = vi.fn()
    render(
      <WorkspaceReplayBar
        snapshot={picking}
        ownerLabel="Chart 1"
        interval="5m"
        onChooseStart={onChooseStart}
        {...callbacks()}
      />
    )
    const field = screen.getByLabelText('Replay start in IST')
    expect(field).toHaveAttribute('type', 'datetime-local')
    expect(screen.getByRole('button', { name: 'Go' })).toBeDisabled()
    fireEvent.change(field, { target: { value: '2026-10-01T10:15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Go' }))
    expect(onChooseStart).toHaveBeenCalledExactlyOnceWith({ kind: 'time', time: T })
    fireEvent.click(screen.getByRole('button', { name: 'Random' }))
    expect(onChooseStart).toHaveBeenLastCalledWith({ kind: 'random' })
  })

  it('takes a date alone on a daily chart, as the whole of that day', () => {
    const onChooseStart = vi.fn()
    render(
      <WorkspaceReplayBar
        snapshot={picking}
        ownerLabel="Chart 1"
        interval="D"
        onChooseStart={onChooseStart}
        {...callbacks()}
      />
    )
    const field = screen.getByLabelText('Replay start in IST')
    expect(field).toHaveAttribute('type', 'date')
    fireEvent.change(field, { target: { value: '2026-10-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Go' }))
    // 23:59:59 IST on 1 Oct 2026.
    expect(onChooseStart).toHaveBeenCalledWith({
      kind: 'time',
      time: Date.UTC(2026, 9, 1, 18, 29, 59) / 1000,
    })
  })

  it('shows older history loading between replays, and no start form without a handler', () => {
    const view = render(
      <WorkspaceReplayBar
        snapshot={{ ...picking, phase: 'idle', ownerId: null }}
        notice="Loading older history on Chart 1 for the replay start"
        {...callbacks()}
      />
    )
    expect(screen.getByText('Loading older history on Chart 1 for the replay start')).toBeVisible()
    view.rerender(<WorkspaceReplayBar snapshot={picking} ownerLabel="Chart 1" {...callbacks()} />)
    expect(screen.queryByLabelText('Replay start in IST')).toBeNull()
  })
})

describe('replay and Escape', () => {
  it('cancels choosing a start bar, and leaves the side panel to a later press', () => {
    const handlers = callbacks()
    render(<WorkspaceReplayBar snapshot={picking} ownerLabel="Chart 1" {...handlers} />)
    // The page's own Escape closes a side panel unless something says it is open.
    expect(
      document.querySelector('[data-trading-dialog-open="true"][aria-label="Workspace replay"]')
    ).not.toBeNull()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(handlers.onStop).toHaveBeenCalledOnce()
  })

  it('does not end an active replay on Escape', () => {
    const handlers = callbacks()
    render(<WorkspaceReplayBar snapshot={active(member())} {...handlers} />)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(handlers.onStop).not.toHaveBeenCalled()
  })

  it('closes the leave confirm on Escape and stays in replay', () => {
    const handlers = callbacks()
    const onCancelExit = vi.fn()
    const onConfirmExit = vi.fn()
    render(
      <WorkspaceReplayBar
        snapshot={active(member())}
        confirmExit
        onCancelExit={onCancelExit}
        onConfirmExit={onConfirmExit}
        {...handlers}
      />
    )
    const dialog = screen.getByRole('dialog', { name: 'Leave replay?' })
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onCancelExit).toHaveBeenCalledOnce()
    expect(onConfirmExit).not.toHaveBeenCalled()
    expect(handlers.onStop).not.toHaveBeenCalled()
  })
})
