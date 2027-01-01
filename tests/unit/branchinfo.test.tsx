// @vitest-environment jsdom
import './dialog'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { BranchInfo } from '../../src/renderer/BranchInfo'
import { InfoPaneContext, useInfoPane } from '../../src/renderer/InfoPaneContext'
import type { Api } from '../../src/shared/api'

afterEach(cleanup)

function makeApi(overrides: Partial<Api> = {}): Api {
  return {
    branchInfo: vi.fn(async () => ({ branch: 'feat/info-pane', ahead: 1, behind: 0 })),
    reviewDiff: vi.fn(async () => [
      { path: 'src/foo.ts', status: 'M', before: '', after: '', language: 'typescript' },
    ]),
    ...overrides,
  } as unknown as Api
}

function wrap(api: Api, folder: string | null, openFile = vi.fn()): ReactNode {
  return (
    <InfoPaneContext.Provider value={{ api, folder, refresh: 0, openFile }}>
      <BranchInfo />
    </InfoPaneContext.Provider>
  )
}

describe('BranchInfo', () => {
  it('renders nothing when folder is null', () => {
    const { container } = render(wrap(makeApi(), null))
    expect(container.firstChild).toBeNull()
  })

  it('shows branch name and ahead count', async () => {
    render(wrap(makeApi(), '/work/demo'))
    await act(() => Promise.resolve())
    expect(screen.getByText('feat/info-pane')).toBeTruthy()
    expect(screen.getByText('+1')).toBeTruthy()
  })

  it('lists changed files', async () => {
    render(wrap(makeApi(), '/work/demo'))
    await act(() => Promise.resolve())
    expect(screen.getByText('foo.ts')).toBeTruthy()
    expect(screen.getByText('M')).toBeTruthy()
  })

  it('shows Open button on hover and calls openFile', async () => {
    const openFile = vi.fn()
    render(wrap(makeApi(), '/work/demo', openFile))
    await act(() => Promise.resolve())
    const fileRow = screen.getByRole('listitem')
    fireEvent.mouseEnter(fileRow)
    const btn = screen.getByRole('button', { name: /open/i })
    fireEvent.click(btn)
    expect(openFile).toHaveBeenCalledWith('src/foo.ts')
  })
})

describe('useInfoPane', () => {
  it('returns default context values when no provider is present', () => {
    let result: ReturnType<typeof useInfoPane> | null = null
    function Capture(): ReactNode {
      result = useInfoPane()
      return null
    }
    render(<Capture />)
    expect(result!.folder).toBeNull()
    expect(result!.refresh).toBe(0)
  })
})
