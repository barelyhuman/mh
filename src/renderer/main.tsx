import { createRoot } from 'react-dom/client'
import type { Api } from '../shared/api'
import { App } from './App'
import './styles.css'

declare global { interface Window { planflow: Api } }

createRoot(document.getElementById('root')!).render(<App api={window.planflow} />)
