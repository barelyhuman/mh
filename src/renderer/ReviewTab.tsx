import { DiffEditor } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useReview } from './ReviewContext'
import type { DiffFile } from '../shared/api'

interface DirNode {
  kind: 'dir'
  name: string
  path: string
  children: TreeItem[]
}

interface FileNode {
  kind: 'file'
  name: string
  path: string
  status: string
}

type TreeItem = DirNode | FileNode

function insertIntoTree(items: TreeItem[], parts: string[], file: DiffFile, depth: number): void {
  if (depth === parts.length - 1) {
    items.push({ kind: 'file', name: parts[depth]!, path: file.path, status: file.status })
    return
  }
  const dirName = parts[depth]!
  const dirPath = parts.slice(0, depth + 1).join('/')
  let dir = items.find((item): item is DirNode => item.kind === 'dir' && item.name === dirName)
  if (!dir) {
    dir = { kind: 'dir', name: dirName, path: dirPath, children: [] }
    items.push(dir)
  }
  insertIntoTree(dir.children, parts, file, depth + 1)
}

function buildTree(files: DiffFile[]): TreeItem[] {
  const result: TreeItem[] = []
  for (const file of files) insertIntoTree(result, file.path.split('/'), file, 0)
  return result
}

interface FlatItem {
  kind: 'dir' | 'file'
  name: string
  path: string
  status?: string
  depth: number
}

function flattenTree(items: TreeItem[], depth: number, collapsed: Set<string>): FlatItem[] {
  const result: FlatItem[] = []
  for (const item of items) {
    if (item.kind === 'dir') {
      result.push({ kind: 'dir', name: item.name, path: item.path, depth })
      if (!collapsed.has(item.path)) result.push(...flattenTree(item.children, depth + 1, collapsed))
    } else {
      result.push({ kind: 'file', name: item.name, path: item.path, status: item.status, depth })
    }
  }
  return result
}

function useDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (e: MediaQueryListEvent): void => setDark(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return dark
}

function parentDir(filePath: string): string | null {
  const slash = filePath.lastIndexOf('/')
  return slash > 0 ? filePath.slice(0, slash) : null
}

export function ReviewTab(): React.ReactNode {
  const { files } = useReview()
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [splitMode, setSplitMode] = useState(true)
  const editorRef = useRef<editor.IStandaloneDiffEditor | null>(null)
  const paneRef = useRef<HTMLDivElement>(null)
  const dark = useDark()

  const tree = useMemo(() => buildTree(files), [files])
  const flatItems = useMemo(() => flattenTree(tree, 0, collapsed), [tree, collapsed])
  const visibleFiles = useMemo(() => flatItems.filter((i): i is FlatItem & { kind: 'file' } => i.kind === 'file'), [flatItems])

  // Auto-select first file when files change
  useEffect(() => {
    if (files.length > 0 && !files.find((f) => f.path === selectedPath)) {
      setSelectedPath(files[0]!.path)
    } else if (files.length === 0) {
      setSelectedPath(null)
    }
  }, [files, selectedPath])

  // Auto-focus the pane when the tab becomes active
  useEffect(() => { paneRef.current?.focus() }, [files])

  const selectedFile = files.find((f) => f.path === selectedPath)

  const selectFile = useCallback((path: string) => {
    setSelectedPath(path)
    paneRef.current?.focus()
  }, [])

  const toggleDir = useCallback((dirPath: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(dirPath)) next.delete(dirPath)
      else next.add(dirPath)
      return next
    })
  }, [])

  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = visibleFiles.findIndex((f) => f.path === selectedPath)

    if (e.key === 'j' || (e.key === 'ArrowDown' && !e.metaKey)) {
      e.preventDefault()
      const next = visibleFiles[idx + 1] ?? visibleFiles[0]
      if (next) setSelectedPath(next.path)
    } else if (e.key === 'k' || (e.key === 'ArrowUp' && !e.metaKey)) {
      e.preventDefault()
      const prev = visibleFiles[idx - 1] ?? visibleFiles[visibleFiles.length - 1]
      if (prev) setSelectedPath(prev.path)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      const dir = parentDir(selectedPath ?? '')
      if (dir && !collapsed.has(dir)) setCollapsed((prev) => new Set([...prev, dir]))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      const dir = parentDir(selectedPath ?? '')
      if (dir && collapsed.has(dir)) setCollapsed((prev) => { const next = new Set(prev); next.delete(dir); return next })
    } else if (e.key === 'n') {
      e.preventDefault()
      editorRef.current?.goToDiff('next')
    } else if (e.key === 'p') {
      e.preventDefault()
      editorRef.current?.goToDiff('previous')
    } else if (e.key === 'Escape') {
      document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
    }
  }, [visibleFiles, selectedPath, collapsed])

  if (files.length === 0) {
    return (
      <div className="tab-view review-tab">
        <div className="review-empty">No changes since last commit.</div>
      </div>
    )
  }

  return (
    <div className="tab-view review-tab">
      <div className="review-tab-body">
        {/* Left pane: file tree */}
        <div
          ref={paneRef}
          className="review-files"
          tabIndex={0}
          onKeyDown={onKeyDown}
          role="tree"
          aria-label="Changed files"
        >
          {flatItems.map((item) => {
            if (item.kind === 'dir') {
              const isOpen = !collapsed.has(item.path)
              return (
                <div
                  key={item.path}
                  className="review-dir"
                  style={{ paddingLeft: item.depth * 12 + 8 }}
                  role="treeitem"
                  aria-expanded={isOpen}
                  onClick={() => toggleDir(item.path)}
                >
                  <span className="review-dir-arrow" aria-hidden>{isOpen ? '▾' : '▸'}</span>
                  <span className="review-dir-name">{item.name}</span>
                </div>
              )
            }
            return (
              <div
                key={item.path}
                className={`review-file${item.path === selectedPath ? ' review-file-selected' : ''}`}
                style={{ paddingLeft: item.depth * 12 + 8 }}
                role="treeitem"
                aria-selected={item.path === selectedPath}
                onClick={() => selectFile(item.path)}
              >
                <span className="review-file-name">{item.name}</span>
                <span className={`review-file-status review-status-${item.status}`}>{item.status}</span>
              </div>
            )
          })}
        </div>

        {/* Right pane: diff editor */}
        <div className="review-diff-wrap">
          {splitMode && (
            <div className="review-diff-header" aria-hidden>
              <span>before</span>
              <span>after</span>
            </div>
          )}
          <div className="review-diff-editor">
            <DiffEditor
              original={selectedFile?.before ?? ''}
              modified={selectedFile?.after ?? ''}
              language={selectedFile?.language ?? 'plaintext'}
              theme={dark ? 'vs-dark' : 'vs'}
              height="100%"
              options={{
                fontSize: 13,
                lineHeight: 20,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                renderSideBySide: splitMode,
                readOnly: true,
                padding: { top: 8, bottom: 8 },
                renderLineHighlight: 'none',
                overviewRulerLanes: 0,
                hideCursorInOverviewRuler: true,
              }}
              onMount={(ed) => { editorRef.current = ed }}
            />
          </div>
          <div className="review-diff-footer">
            <button
              type="button"
              className={`review-mode-btn${splitMode ? ' review-mode-active' : ''}`}
              onClick={() => setSplitMode(true)}
            >split</button>
            <span className="review-mode-sep" aria-hidden>·</span>
            <button
              type="button"
              className={`review-mode-btn${!splitMode ? ' review-mode-active' : ''}`}
              onClick={() => setSplitMode(false)}
            >inline</button>
          </div>
        </div>
      </div>

      {/* Keyboard hint bar */}
      <div className="review-hints" aria-hidden>
        j/k file · n/p change · ←/→ collapse/expand · esc chat
      </div>
    </div>
  )
}
