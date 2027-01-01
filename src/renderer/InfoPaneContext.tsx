import { createContext, useContext } from 'react'
import type { Api } from '../shared/api'

export interface InfoPaneCtx {
  api: Api
  folder: string | null
  refresh: number
  openFile: (relativePath: string) => void
}

const noopApi = {} as Api
export const InfoPaneContext = createContext<InfoPaneCtx>({ api: noopApi, folder: null, refresh: 0, openFile: () => {} })

export function useInfoPane(): InfoPaneCtx {
  return useContext(InfoPaneContext)
}
