import { createRoot } from 'react-dom/client'
import type { Api } from '../shared/api'
import { App } from './App'
import { ExtensionsProvider } from './Extensions'
import { PlanProvider } from './PlanContext'
import { PlanTab } from './PlanTab'
import './styles.css'

declare global { interface Window { planflow: Api } }

const api = window.planflow
createRoot(document.getElementById('root')!).render(
  <ExtensionsProvider api={api} bundled={(app) => {
    app.tabs.add('plan', { title: 'Plan', render: () => <PlanTab /> })
  }}>
    <PlanProvider>
      <App api={api} />
    </PlanProvider>
  </ExtensionsProvider>,
)
