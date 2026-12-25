// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Markdown } from '../../src/renderer/Markdown'

afterEach(cleanup)

describe('a reply', () => {
  it('offers a picture as a link, since the page may not load it', () => {
    const { container } = render(<Markdown text={'![A chart](https://example.com/a.png) ![](https://example.com/b.png)'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByRole('link', { name: 'A chart' }).getAttribute('href')).toBe('https://example.com/a.png')
    expect(screen.getByRole('link', { name: 'https://example.com/b.png' })).toBeTruthy()
  })

  it('never puts a link inside a link, or links an address it will not open', () => {
    const { container } = render(<Markdown text={'[![A badge](https://example.com/a.png)](https://example.com) ![Inline](data:image/png;base64,AA)'} />)
    expect(container.querySelectorAll('a')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'A badge' }).getAttribute('href')).toBe('https://example.com')
    expect(container.textContent).toContain('Inline')
  })

  it('lets each block take its own direction, but not code', () => {
    const { container } = render(<Markdown text={'# Title\n\nשלום\n\n- one\n\n```\ncode\n```'} />)
    for (const tag of ['h1', 'p', 'ul']) expect(container.querySelector(tag)!.getAttribute('dir')).toBe('auto')
    expect(container.querySelector('pre')!.hasAttribute('dir')).toBe(false)
  })
})
