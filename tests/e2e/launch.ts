import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type ElectronApplication, type Page } from '@playwright/test'

export interface Running {
  app: ElectronApplication
  page: Page
  root: string
  /** The home workspace. */
  folder: string
  /** Another folder to switch to. */
  project: string
  pid: () => number
  errors: string[]
}

/** Never touches the real ~/.planflow. Pass `root` to restart on the same data. */
export async function launch(options: { root?: string; scheme?: 'light' | 'dark'; env?: Record<string, string> } = {}): Promise<Running> {
  const root = options.root ?? mkdtempSync(join(tmpdir(), 'planflow-e2e-'))
  const project = join(root, 'demo-project')
  mkdirSync(project, { recursive: true })
  const pidFile = join(root, 'agent.pid')
  const app = await _electron.launch({
    args: [resolve('out/main/index.js')],
    env: {
      ...(process.env as Record<string, string>),
      PLANFLOW_AGENT: JSON.stringify(['node', resolve('tests/fixtures/fake-agent.mjs')]),
      PLANFLOW_HOME: join(root, 'home'),
      PLANFLOW_USER_DATA: join(root, 'user-data'),
      FAKE_PID_FILE: pidFile,
      ...options.env,
    },
  })
  const page = await app.firstWindow()
  // The real pointer resting over a test window would hover things, and end up in screenshots.
  // Playwright's own clicks do not go through the system, so they still work.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setIgnoreMouseEvents(true))
  // macOS still reports a pointer resting where the window appears, which would move a list's
  // highlight. No app test depends on a mouse-move handler, so none reaches the page.
  const still = (): void => window.addEventListener('mousemove', (e) => e.stopImmediatePropagation(), true)
  await page.addInitScript(still)
  await page.evaluate(still)
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ colorScheme: options.scheme ?? 'light' })
  return { app, page, root, folder: join(root, 'home', 'workspace'), project, pid: () => Number(readFileSync(pidFile, 'utf8')), errors }
}
