import '@fontsource-variable/anybody/standard.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import './styles/tokens.css'
import './styles/page.css'
import './styles/home.css'
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { pathOfOldLink } from './route.ts'

async function firstPage(): Promise<ReactNode> {
  if (location.pathname === '/pay') {
    const { PayPage } = await import('./PayPage.tsx')
    return <PayPage />
  }
  const path = pathOfOldLink(location.hash)
  if (path) history.replaceState(null, '', path)
  const { App, loadTools } = await import('./App.tsx')
  // The tools come while the visitor reads, so that they open at once.
  setTimeout(() => void loadTools().catch(() => {}), 2_000)
  return <App />
}

void firstPage().then((page) =>
  createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>),
)
