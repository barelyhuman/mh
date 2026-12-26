import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import type { ContextMenuParams, MenuItemConstructorOptions, Rectangle } from 'electron'

/** Where the window was, if that is still on a display that is there. */
export function savedBounds(file: string, displays: Rectangle[]): Rectangle | undefined {
  let saved: Partial<Rectangle>
  try {
    saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<Rectangle>
  } catch {
    return undefined
  }
  const { x, y, width, height } = saved ?? {}
  if (![x, y, width, height].every(Number.isFinite)) return undefined
  const bounds = { x: x!, y: y!, width: width!, height: height! }
  // Enough of the title bar must be reachable to drag it back.
  const reachable = displays.some((d) => bounds.x + bounds.width > d.x + 100 && bounds.x < d.x + d.width - 100
    && bounds.y >= d.y && bounds.y < d.y + d.height - 50)
  return reachable ? bounds : undefined
}

export function saveBounds(file: string, bounds: Rectangle): void {
  try {
    writeFileSync(file, JSON.stringify(bounds))
  } catch {
    // Not worth failing a quit over.
  }
}

/** The keys held down now. Electron has no way to ask; macOS does. */
const modifierFlags = (): Promise<string> => new Promise((done) => {
  execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("AppKit"); $.NSEvent.modifierFlags'], { timeout: 2000 }, (error, out) => done(error ? '' : out))
})
const SHIFT = 1 << 17

/** No extensions: asked for on the command line, or by holding ⇧ while starting. */
export async function safeMode(argv: string[], platform: NodeJS.Platform, flags = modifierFlags): Promise<boolean> {
  if (argv.includes('--safe-mode')) return true
  return platform === 'darwin' && (Number(await flags()) & SHIFT) !== 0
}

/** What a page may ask of the system. Electron grants whatever nothing refuses. */
export const permitted = (permission: string): boolean => permission === 'clipboard-sanitized-write'

export const background = (dark: boolean): string => (dark ? '#181818' : '#f9f8f8')

/** The right-click menu for text. Empty where there is nothing to do. */
export function textMenu(params: Pick<ContextMenuParams, 'isEditable' | 'selectionText' | 'linkURL' | 'editFlags'>, copyLink: (url: string) => void): MenuItemConstructorOptions[] {
  const { canCut, canCopy, canPaste, canSelectAll } = params.editFlags
  if (params.isEditable) {
    return [{ role: 'cut', enabled: canCut }, { role: 'copy', enabled: canCopy }, { role: 'paste', enabled: canPaste }, { type: 'separator' }, { role: 'selectAll', enabled: canSelectAll }]
  }
  return [
    ...(params.selectionText.trim() ? [{ role: 'copy' as const }] : []),
    ...(params.linkURL ? [{ label: 'Copy Link', click: () => copyLink(params.linkURL) }] : []),
  ]
}
