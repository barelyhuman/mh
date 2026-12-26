import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildExtension } from '../../src/main/build-extension'
import { Extensions, type Child, type ExtensionsOptions } from '../../src/main/extensions'
import { runHost, type FromHost, type ToHost } from '../../src/main/host'
import type { ExtensionsState } from '../../src/shared/extension'

/** A process that is really just the host's code, run here. */
function child(): Child & { exit: (code: number) => void } {
  let toHost: (event: { data: ToHost }) => void = () => {}
  let toApp: (message: FromHost) => void = () => {}
  let exited: (code: number) => void = () => {}
  runHost(
    { on: (_event, listener) => { toHost = listener }, postMessage: (message) => queueMicrotask(() => toApp(message)) },
    // Read and evaluated, so that the module runner's cache never answers for a new build.
    (file) => import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(readFileSync(file, 'utf8'))}`),
  )
  return {
    post: (data) => queueMicrotask(() => toHost({ data })),
    onMessage: (listener) => { toApp = listener },
    onExit: (listener) => { exited = listener },
    kill: () => exited(0),
    exit: (code) => exited(code),
  }
}

let loader: Extensions | null = null
afterEach(() => { loader?.dispose(); loader = null })

function setup(more: Partial<ExtensionsOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'planflow-ext-'))
  const dir = join(root, 'extensions')
  mkdirSync(dir)
  const children: ReturnType<typeof child>[] = []
  const states: ExtensionsState[] = []
  loader = new Extensions({
    dir, app: process.cwd(), cache: join(root, 'cache'), settings: join(root, 'extensions.json'), safe: false, build: buildExtension,
    fork: () => { const made = child(); children.push(made); return made },
    onChange: (state) => states.push(state), ...more,
  })
  const write = (name: string, files: Record<string, string>, manifest: object = {}): void => {
    mkdirSync(join(dir, name, 'lib'), { recursive: true })
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, name, file), text)
    const entries = { ...(files['ui.tsx'] !== undefined && { ui: 'ui.tsx' }), ...(files['main.ts'] !== undefined && { main: 'main.ts' }) }
    writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ apiVersion: 1, ...entries, ...manifest }))
  }
  const list = () => loader!.state().list
  return { root, dir, write, list, children, states, loader }
}

const ui = 'export default () => {}'
const main = `import type { PlanFlowMain } from 'planflow'
export default (app: PlanFlowMain) => {
  app.handle('double', (n: number) => n * 2)
  app.handle('fail', () => { throw new Error('no') })
  app.handle('forever', () => new Promise(() => {}))
}`

describe('the loader', () => {
  it('builds both sides and calls the Node one', async () => {
    const { write, list, loader } = setup()
    write('one', { 'ui.tsx': ui, 'main.ts': main })
    await loader.start()
    const [one] = list()
    expect(one).toMatchObject({ name: 'one', disabled: false, error: null, url: `planflow-ext://bundle/one/${one!.version}/ui.mjs` })
    expect(readFileSync(loader.file(new URL(one!.url!).pathname)!, 'utf8')).toContain('export')
    await expect(loader.call('one', one!.version, 'double', [4])).resolves.toBe(8)
    await expect(loader.call('one', one!.version, 'fail', [])).rejects.toThrow('no')
    await expect(loader.call('one', one!.version, 'missing', [])).rejects.toThrow('No handler called “missing”.')
    await expect(loader.call('one', one!.version - 1, 'double', [1])).rejects.toThrow('reloaded')
  })

  it('serves nothing from outside what it built', async () => {
    const { loader } = setup()
    await loader.start()
    expect(loader.file('/../extensions.json')).toBeNull()
    expect(loader.file('/%2e%2e/%2e%2e/etc/hosts')).toBeNull()
    expect(loader.file('/one/1/ui.mjs')).toBeNull()
  })

  it('reloads only what changed, and forgets what was deleted', async () => {
    const { dir, write, list, loader, children } = setup()
    write('one', { 'ui.tsx': ui, 'main.ts': main })
    write('two', { 'ui.tsx': ui })
    mkdirSync(join(dir, 'not-one'))
    await loader.start()
    const [one, two] = list()
    const waiting = loader.call('one', one!.version, 'forever', [])
    const stopped = expect(waiting).rejects.toThrow('reloaded')
    await loader.refresh()
    expect(list().map((e) => e.version)).toEqual([one!.version, two!.version])

    writeFileSync(join(dir, 'one', 'lib', 'more.ts'), 'export const more = 1')
    await loader.refresh()
    await stopped
    expect(list()[0]!.version).toBeGreaterThan(two!.version)
    expect(list()[1]!.version).toBe(two!.version)
    expect(children).toHaveLength(2)
    expect(list()[0]!.error).toBeNull()

    rmSync(join(dir, 'one'), { recursive: true })
    await loader.refresh()
    expect(list().map((e) => e.name)).toEqual(['two'])
  })

  it('notices a save by itself', async () => {
    const { write, list, loader } = setup()
    await loader.start()
    write('late', { 'ui.tsx': ui })
    await vi.waitFor(() => expect(list().map((e) => e.name)).toEqual(['late']), { timeout: 5000 })
  })

  it.each<[string, Record<string, string>, object, RegExp]>([
    ['does not compile', { 'ui.tsx': 'export default (' }, {}, /./],
    ['imports what is not there', { 'ui.tsx': "import x from 'nowhere'\nexport default () => x" }, {}, /nowhere/],
    ['is for another API', { 'ui.tsx': ui }, { apiVersion: 2 }, /API 2; this app has 1/],
    ['points outside its folder', {}, { ui: '../other.ts' }, /outside/],
    ['throws as it activates', { 'main.ts': "export default () => { throw new Error('broken') }" }, {}, /broken/],
    ['has nothing to activate', { 'main.ts': 'export const nothing = 1' }, {}, /no default export/],
  ])('reports one that %s', async (_case, files, manifest, message) => {
    const { write, list, loader } = setup()
    write('bad', files, manifest)
    await loader.start()
    expect(list()).toEqual([expect.objectContaining({ name: 'bad', url: null, error: expect.stringMatching(message) })])
  })

  it('gives up on a Node side that never finishes activating', async () => {
    const { write, list, loader } = setup({ patience: 30 })
    write('stuck', { 'main.ts': 'export default () => new Promise(() => {})' })
    await loader.start()
    expect(list()[0]!.error).toMatch('did not finish')
  })

  it('reports a Node side that stops', async () => {
    const { write, list, loader, children, states } = setup()
    write('one', { 'main.ts': main })
    await loader.start()
    const { version } = list()[0]!
    const waiting = loader.call('one', version, 'forever', [])
    const stopped = expect(waiting).rejects.toThrow('exit 1')
    children[0]!.exit(1)
    await stopped
    expect(states.at(-1)!.list[0]!.error).toMatch('exit 1')
    await expect(loader.call('one', version, 'double', [1])).rejects.toThrow('stopped')
  })

  it('has no Node side to call without one', async () => {
    const { write, list, loader } = setup()
    write('one', { 'ui.tsx': ui })
    await loader.start()
    await expect(loader.call('one', list()[0]!.version, 'x', [])).rejects.toThrow('no Node side')
  })

  it('passes on what a Node side says, and lends it the app’s packages', async () => {
    const said: unknown[] = []
    const { write, list, loader } = setup({ onEvent: (...event) => said.push(event) })
    write('one', { 'main.ts': `export default (app) => app.handle('go', () => {
      app.emit('data', app.require('node:path').basename(app.resolve('react')))
    })` })
    await loader.start()
    const { version } = list()[0]!
    await loader.call('one', version, 'go', [])
    expect(said).toEqual([['one', version, 'data', ['index.js']]])
  })

  it('takes a bundled one over a folder of the same name, and starts all afresh when asked', async () => {
    const bundled = mkdtempSync(join(tmpdir(), 'planflow-bundled-'))
    mkdirSync(join(bundled, 'one'))
    writeFileSync(join(bundled, 'one', 'package.json'), '{"apiVersion":1,"ui":"ui.tsx"}')
    writeFileSync(join(bundled, 'one', 'ui.tsx'), "export default () => 'bundled'")
    const { write, list, loader } = setup({ bundled })
    write('one', { 'ui.tsx': "export default () => 'mine'" })
    await loader.start()
    expect(list()).toHaveLength(1)
    expect(list()[0]!.bundled).toBe(true)
    expect(readFileSync(loader.file(new URL(list()[0]!.url!).pathname)!, 'utf8')).toContain('bundled')
    const before = list()[0]!.version
    await loader.reload()
    expect(list()[0]!.version).toBeGreaterThan(before)
  })

  it('remembers what is disabled', async () => {
    const { root, write, list, loader } = setup()
    write('one', { 'ui.tsx': ui, 'main.ts': main })
    writeFileSync(join(root, 'extensions.json'), 'nonsense')
    await loader.start()
    await loader.setDisabled('one', true)
    expect(list()[0]).toMatchObject({ disabled: true, url: null })
    expect(JSON.parse(readFileSync(join(root, 'extensions.json'), 'utf8'))).toEqual({ disabled: ['one'] })
    await loader.setDisabled('one', false)
    expect(list()[0]).toMatchObject({ disabled: false, error: null })
    expect(list()[0]!.url).not.toBeNull()
  })

  it('loads nothing in safe mode', async () => {
    const { write, list, loader, states } = setup({ safe: true })
    write('one', { 'ui.tsx': ui })
    await loader.start()
    await loader.setDisabled('one', false)
    expect(list()).toEqual([])
    expect(states).toEqual([{ safe: true, list: [] }])
  })

})
