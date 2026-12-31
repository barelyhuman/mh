// @vitest-environment jsdom
import './dialog'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parsePlanSteps, PlanProvider, usePlan } from '../../src/renderer/PlanContext'
import { PlanTab } from '../../src/renderer/PlanTab'
import type { ReactNode } from 'react'

afterEach(cleanup)

describe('parsePlanSteps', () => {
  it('returns null for text with fewer than 2 numbered items', () => {
    expect(parsePlanSteps('Just text')).toBeNull()
    expect(parsePlanSteps('1. Only one step')).toBeNull()
  })

  it('extracts two or more numbered items as steps', () => {
    expect(parsePlanSteps('1. First\n2. Second')).toEqual(['First', 'Second'])
    expect(parsePlanSteps('1. A\n2. B\n3. C')).toEqual(['A', 'B', 'C'])
  })

  it('ignores lines that are not numbered list items', () => {
    const text = 'Here is the plan:\n\n1. Do this\n2. Then that\n\nThat is all.'
    expect(parsePlanSteps(text)).toEqual(['Do this', 'Then that'])
  })

  it('strips trailing whitespace from steps', () => {
    expect(parsePlanSteps('1. Step one  \n2. Step two  ')).toEqual(['Step one', 'Step two'])
  })
})

describe('PlanProvider', () => {
  function Consumer(): ReactNode {
    const { steps, setPlan, activateThread } = usePlan()
    return (
      <div>
        <span data-testid="steps">{steps.join('|')}</span>
        <button onClick={() => setPlan('t1', ['A', 'B'])}>set t1</button>
        <button onClick={() => setPlan('t2', ['X', 'Y'])}>set t2</button>
        <button onClick={() => activateThread('t1')}>activate t1</button>
        <button onClick={() => activateThread('t2')}>activate t2</button>
        <button onClick={() => activateThread('none')}>activate none</button>
      </div>
    )
  }

  it('starts with empty steps', () => {
    render(<PlanProvider><Consumer /></PlanProvider>)
    expect(screen.getByTestId('steps').textContent).toBe('')
  })

  it('setPlan updates steps immediately', () => {
    render(<PlanProvider><Consumer /></PlanProvider>)
    act(() => fireEvent.click(screen.getByText('set t1')))
    expect(screen.getByTestId('steps').textContent).toBe('A|B')
  })

  it('activateThread restores a previously set plan', () => {
    render(<PlanProvider><Consumer /></PlanProvider>)
    act(() => fireEvent.click(screen.getByText('set t1')))
    act(() => fireEvent.click(screen.getByText('set t2')))
    // t2 is now active; activate t1 should bring back A|B
    act(() => fireEvent.click(screen.getByText('activate t1')))
    expect(screen.getByTestId('steps').textContent).toBe('A|B')
  })

  it('activateThread with unknown id clears steps', () => {
    render(<PlanProvider><Consumer /></PlanProvider>)
    act(() => fireEvent.click(screen.getByText('set t1')))
    act(() => fireEvent.click(screen.getByText('activate none')))
    expect(screen.getByTestId('steps').textContent).toBe('')
  })

  it('promptFn ref is callable', () => {
    const fn = vi.fn()
    function FnSetter(): ReactNode {
      const { promptFn } = usePlan()
      promptFn.current = fn
      return <button onClick={() => promptFn.current('hello')}>call</button>
    }
    render(<PlanProvider><FnSetter /></PlanProvider>)
    act(() => fireEvent.click(screen.getByText('call')))
    expect(fn).toHaveBeenCalledWith('hello')
  })
})

describe('PlanTab', () => {
  it('shows an empty state when there are no steps', () => {
    render(<PlanProvider><PlanTab /></PlanProvider>)
    expect(screen.getByText('Ask for a plan to get started.')).toBeTruthy()
  })

  it('renders plan steps from context', () => {
    function Setup(): ReactNode {
      const { setPlan } = usePlan()
      return <button onClick={() => setPlan('t1', ['First step', 'Second step'])}>load</button>
    }
    render(<PlanProvider><Setup /><PlanTab /></PlanProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    expect(screen.getByText('First step')).toBeTruthy()
    expect(screen.getByText('Second step')).toBeTruthy()
  })

  it('Send comments button is disabled when no comments entered', () => {
    function Setup(): ReactNode {
      const { setPlan } = usePlan()
      return <button onClick={() => setPlan('t1', ['A', 'B'])}>load</button>
    }
    render(<PlanProvider><Setup /><PlanTab /></PlanProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    expect(screen.getByText<HTMLButtonElement>('Send comments').disabled).toBe(true)
  })

  it('Send comments button sends non-empty comments via promptFn', () => {
    const fn = vi.fn()
    function Setup(): ReactNode {
      const { setPlan, promptFn } = usePlan()
      promptFn.current = fn
      return <button onClick={() => setPlan('t1', ['A', 'B'])}>load</button>
    }
    render(<PlanProvider><Setup /><PlanTab /></PlanProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    const input = screen.getByLabelText('Comment on step 1')
    act(() => fireEvent.change(input, { target: { value: 'my comment' } }))
    expect(screen.getByText<HTMLButtonElement>('Send comments').disabled).toBe(false)
    act(() => fireEvent.click(screen.getByText('Send comments')))
    expect(fn).toHaveBeenCalledWith(expect.stringContaining('my comment'))
  })

  it('Run button calls promptFn with plan steps', () => {
    const fn = vi.fn()
    function Setup(): ReactNode {
      const { setPlan, promptFn } = usePlan()
      promptFn.current = fn
      return <button onClick={() => setPlan('t1', ['Do this', 'Do that'])}>load</button>
    }
    render(<PlanProvider><Setup /><PlanTab /></PlanProvider>)
    act(() => fireEvent.click(screen.getByText('load')))
    act(() => fireEvent.click(screen.getByText('Run')))
    expect(fn).toHaveBeenCalledWith(expect.stringContaining('Do this'), true)
    expect(fn).toHaveBeenCalledWith(expect.stringContaining('Do that'), true)
  })
})
