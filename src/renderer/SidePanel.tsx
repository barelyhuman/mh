import type { ReactNode, RefObject } from 'react'
import { LuX } from 'react-icons/lu'
import type { SideChatState, WorkspaceInfo } from '../shared/thread'
import { Composer } from './Composer'
import { PermissionCard } from './Permission'
import { Thread } from './Thread'

interface Props {
  side: SideChatState
  parentTitle: string
  workspace: WorkspaceInfo | null
  draft: string
  onDraft: (text: string) => void
  onSubmit: () => void
  onStop: () => void
  onRetry: (text: string) => void
  onAnswer: (permissionId: string, optionId: string) => void
  onModelOpen: () => void
  modelOpen: boolean
  onClose: () => void
  onRestart: () => void
  problem?: string | null
  inputRef: RefObject<HTMLTextAreaElement | null>
  children?: ReactNode
}

/** The side chat, docked in the right pane beside the conversation it came from. */
export function SidePanel({
  side, parentTitle, workspace, draft, onDraft, onSubmit, onStop, onRetry, onAnswer,
  onModelOpen, modelOpen, onClose, onRestart, problem, inputRef, children,
}: Props) {
  const permission = side.thread.permissions[0]
  return (
    <aside className="sidechat" aria-label="Side chat">
      <div className="side-head">
        <h2 title={side.title}>{side.title}</h2>
        <button type="button" className="icon" aria-label="Close side chat" title="Close side chat" onClick={onClose}>
          <LuX aria-hidden />
        </button>
      </div>
      <Thread
        key={side.id} state={side.thread} agent={side.agent}
        side={{ parentTitle, context: side.context }}
        onChooseModel={onModelOpen} onRetry={onRetry}
      />
      {side.thread.status === 'error' && (
        <div className="column retry"><button onClick={onRestart}>Restart the agent</button></div>
      )}
      {permission && (
        <div className="column dock side-dock">
          <PermissionCard
            key={permission.id} permission={permission}
            context={permission.plan ? `from ${side.agent}` : `in ${workspace?.name ?? 'this folder'}`}
            onAnswer={(option) => onAnswer(permission.id, option)}
          />
        </div>
      )}
      <Composer
        id={`side:${side.id}`} state={side.thread} agent={side.agent} draft={draft} onDraft={onDraft}
        onSubmit={onSubmit} onStop={onStop}
        placeholder={side.thread.items.length === 0 ? 'Ask about this…' : 'Send follow-up'}
        allowPill={false} showWorkspace={false} showMode={false}
        modelOpen={modelOpen} onModel={onModelOpen} problem={problem} inputRef={inputRef}
      >
        {children}
      </Composer>
    </aside>
  )
}
