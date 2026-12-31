import { createRoot } from 'react-dom/client'
import type { Api } from '../shared/api'
import { App } from './App'
import { EditorProvider } from './EditorContext'
import { EditorTab, EditorTabTitle } from './EditorTab'
import { ExtensionsProvider } from './Extensions'
import { PlanProvider } from './PlanContext'
import { PlanTab } from './PlanTab'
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
    }}>
      <PlanProvider>
        <App api={api} />
      </PlanProvider>
    </ExtensionsProvider>
  </EditorProvider>,
)
