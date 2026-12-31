import { useState } from 'react'
import { usePlan } from './PlanContext'

function PlanRow({
  index, step, comment, onComment,
}: {
  index: number; step: string; comment: string; onComment: (c: string) => void
}) {
  return (
    <li className="plan-row">
      <span className="plan-num" aria-hidden>{index}.</span>
      <span className="plan-step">{step}</span>
      <input
        className="plan-comment"
        type="text"
        value={comment}
        onChange={(e) => onComment(e.target.value)}
        placeholder="Comment…"
        aria-label={`Comment on step ${index}`}
      />
    </li>
  )
}

export function PlanTab(): React.ReactNode {
  const { steps, promptFn } = usePlan()
  const [comments, setComments] = useState<Record<number, string>>({})

  const hasComments = Object.values(comments).some((c) => c.trim())

  if (!steps.length) {
    return (
      <div className="tab-view">
        <div className="plan-tab">
          <div className="column">
            <p className="empty">Ask for a plan to get started.</p>
          </div>
        </div>
      </div>
    )
  }

  const handleSendComments = (): void => {
    const parts = steps
      .map((_, i) => (comments[i]?.trim() ? `Step ${i + 1}: ${comments[i]!.trim()}` : null))
      .filter(Boolean) as string[]
    if (!parts.length) return
    promptFn.current(`Please revise the plan based on these comments:\n${parts.join('\n')}`)
    setComments({})
  }

  const handleRun = (): void => {
    const plan = steps.map((s, i) => `${i + 1}. ${s}`).join('\n')
    promptFn.current(`Run this plan:\n${plan}`, true)
  }

  return (
    <div className="tab-view">
      <div className="plan-tab">
        <div className="column">
          <ol className="plan-steps" aria-label="Plan steps">
            {steps.map((step, i) => (
              <PlanRow
                key={i}
                index={i + 1}
                step={step}
                comment={comments[i] ?? ''}
                onComment={(c) => setComments((prev) => ({ ...prev, [i]: c }))}
              />
            ))}
          </ol>
          <div className="plan-actions">
            <button type="button" onClick={handleSendComments} disabled={!hasComments}>
              Send comments
            </button>
            <button type="button" onClick={handleRun}>Run</button>
          </div>
        </div>
      </div>
    </div>
  )
}
