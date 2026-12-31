import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

interface EditorCtx {
  editorPath: string | null
  editorDirty: boolean
  openEditorFile: (path: string) => void
  setEditorDirty: (dirty: boolean) => void
}

const EditorContext = createContext<EditorCtx>({
  editorPath: null, editorDirty: false, openEditorFile: () => {}, setEditorDirty: () => {},
})

export function EditorProvider({ children }: { children: ReactNode }): ReactNode {
  const [editorPath, setEditorPath] = useState<string | null>(null)
  const [editorDirty, setEditorDirty] = useState(false)

  const openEditorFile = useCallback((path: string) => {
    setEditorPath(path)
    setEditorDirty(false)
  }, [])

  return (
    <EditorContext.Provider value={{ editorPath, editorDirty, openEditorFile, setEditorDirty }}>
      {children}
    </EditorContext.Provider>
  )
}

export function useEditor(): EditorCtx {
  return useContext(EditorContext)
}
