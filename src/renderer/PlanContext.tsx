import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'

export interface PlanCtxValue {
  steps: string[]
  setPlan: (threadId: string, steps: string[]) => void
  activateThread: (threadId: string) => void
  promptFn: React.MutableRefObject<(text: string, switchToChat?: boolean) => void>
}

export const PlanContext = createContext<PlanCtxValue>({
  steps: [],
  setPlan: () => {},
  activateThread: () => {},
  promptFn: { current: () => {} },
})

export function usePlan(): PlanCtxValue {
  return useContext(PlanContext)
}

export function PlanProvider({ children }: { children: ReactNode }): ReactNode {
  const plansRef = useRef<Map<string, string[]>>(new Map())
  const [steps, setSteps] = useState<string[]>([])
  const promptFnRef = useRef<(text: string, switchToChat?: boolean) => void>(() => {})

  const setPlan = useCallback((threadId: string, newSteps: string[]) => {
    plansRef.current.set(threadId, newSteps)
    setSteps(newSteps)
  }, [])

  const activateThread = useCallback((threadId: string) => {
    setSteps(plansRef.current.get(threadId) ?? [])
  }, [])

  const value = useMemo<PlanCtxValue>(
    () => ({ steps, setPlan, activateThread, promptFn: promptFnRef }),
    [steps, setPlan, activateThread],
  )

  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>
}

/** Extracts numbered list steps from a markdown reply. Returns null if fewer than 2 steps. */
export function parsePlanSteps(text: string): string[] | null {
  const steps: string[] = []
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*\d+\.\s+(.+?)\s*$/)
    if (match) steps.push(match[1]!)
  }
  return steps.length >= 2 ? steps : null
}
