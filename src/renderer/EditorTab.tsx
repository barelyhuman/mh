import MonacoEditor from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { useCallback, useEffect, useRef, useState } from 'react'
import { LuCircleAlert } from 'react-icons/lu'
import type { Api } from '../shared/api'
import { useEditor } from './EditorContext'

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

export function EditorTabTitle(): React.ReactNode {
  const { editorPath, editorDirty } = useEditor()
  const name = editorPath ? editorPath.split('/').pop() : null
  if (!name) return 'Editor'
  return <>{name}{editorDirty ? ' ●' : ''}</>
}

export function EditorTab({ api }: { api: Api }): React.ReactNode {
  const { editorPath, setEditorDirty } = useEditor()
  const [content, setContent] = useState<string | null>(null)
  const [language, setLanguage] = useState('plaintext')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [dirty, setDirtyState] = useState(false)
  const [diskChanged, setDiskChanged] = useState(false)
  const originalRef = useRef('')
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
  const dark = useDark()

  const setDirty = useCallback((d: boolean) => {
    setDirtyState(d)
    setEditorDirty(d)
  }, [setEditorDirty])

  useEffect(() => {
    if (!editorPath) return
    setContent(null)
    setLoadError(null)
    setDirty(false)
    setDiskChanged(false)

    void api.editorRead(editorPath).then((result) => {
      if (result.error) { setLoadError(result.error); return }
      const text = result.content ?? ''
      originalRef.current = text
      setContent(text)
      setLanguage(result.language ?? 'plaintext')
    })

    void api.editorWatch(editorPath)

    const off = api.onEditorChanged((changed) => {
      if (changed === editorPath) setDiskChanged(true)
    })
    return off
  }, [editorPath, api, setDirty])

  const save = useCallback(async () => {
    if (!editorPath || !dirty) return
    const value = editorRef.current?.getValue()
    if (value === undefined) return
    const result = await api.editorWrite(editorPath, value)
    if (!result.error) {
      originalRef.current = value
      setDirty(false)
      setDiskChanged(false)
    }
  }, [editorPath, dirty, api, setDirty])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); void save() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [save])

  if (!editorPath) {
    return (
      <div className="tab-view editor-empty">
        <p>Press <kbd>⌘P</kbd> to open a file.</p>
      </div>
    )
  }

  return (
    <div className="tab-view editor-tab">
      {diskChanged && dirty && (
        <div className="editor-banner">
          <LuCircleAlert aria-hidden className="attn" />
          File changed on disk — your edits are unsaved.
        </div>
      )}
      {loadError ? (
        <div className="editor-banner editor-banner-error">{loadError}</div>
      ) : content !== null ? (
        <div className="editor-monaco">
          <MonacoEditor
            value={content}
            language={language}
            theme={dark ? 'vs-dark' : 'vs'}
            height="100%"
            options={{
              fontSize: 13,
              lineHeight: 20,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              renderLineHighlight: 'none',
              overviewRulerLanes: 0,
              hideCursorInOverviewRuler: true,
              lineNumbers: 'on',
              wordWrap: 'off',
              tabSize: 2,
              padding: { top: 12, bottom: 12 },
            }}
            onMount={(ed) => { editorRef.current = ed }}
            onChange={(value) => {
              if (value !== undefined) setDirty(value !== originalRef.current)
            }}
          />
        </div>
      ) : null}
    </div>
  )
}
