import { createRoot } from 'react-dom/client'
import type { Api } from '../shared/api'
import { App } from './App'
import { ExtensionsProvider } from './Extensions'
import './styles.css'

declare global { interface Window { planflow: Api } }

const api = window.planflow
createRoot(document.getElementById('root')!).render(
  <ExtensionsProvider api={api}>
    <App api={api} />
  </ExtensionsProvider>,
)
