import { createRoot } from 'react-dom/client'
import type { Api } from '../shared/api'
import { App } from './App'
import { BranchInfo } from './BranchInfo'
import { EditorProvider } from './EditorContext'
import { EditorTab, EditorTabTitle } from './EditorTab'
import { ExtensionsProvider } from './Extensions'
import { PlanProvider } from './PlanContext'
import { PlanTab } from './PlanTab'
import { ReviewProvider } from './ReviewContext'
import { ReviewTab } from './ReviewTab'
import { TerminalTab } from '../../resources/extensions/terminal/ui'
import './styles.css'

declare global { interface Window { planflow: Api } }

const api = window.planflow
createRoot(document.getElementById('root')!).render(
  <EditorProvider>
    <ExtensionsProvider api={api} bundled={(app) => {
      app.tabs.add('plan', { title: 'Plan', render: () => <PlanTab /> })
      app.tabs.add('editor', {
        title: 'Editor',
        renderTitle: () => <EditorTabTitle />,
        render: () => <EditorTab api={api} />,
      })
      app.tabs.add('review', { title: 'Review', render: () => <ReviewTab /> })
      app.tabs.add('terminal', { title: 'Terminal', render: () => <TerminalTab api={api} /> })
      app.info.add('branch', { title: 'Branch', render: () => <BranchInfo /> })
    }}>
      <PlanProvider>
        <ReviewProvider>
          <App api={api} />
        </ReviewProvider>
      </PlanProvider>
    </ExtensionsProvider>
  </EditorProvider>,
)
