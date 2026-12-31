import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import type { DiffFile } from '../shared/api'

interface ReviewCtx {
  files: DiffFile[]
  setFiles: (files: DiffFile[]) => void
}

const ReviewContext = createContext<ReviewCtx>({ files: [], setFiles: () => {} })

export function useReview(): ReviewCtx {
  return useContext(ReviewContext)
}

export function ReviewProvider({ children }: { children: ReactNode }): ReactNode {
  const [files, setFilesState] = useState<DiffFile[]>([])
  const setFiles = useCallback((next: DiffFile[]) => setFilesState(next), [])
  return <ReviewContext.Provider value={{ files, setFiles }}>{children}</ReviewContext.Provider>
}
