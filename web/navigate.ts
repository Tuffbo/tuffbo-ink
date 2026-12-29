import { isPage } from '../src/pages.ts'

const OPENED = 'tuffbo:page'

/** Opens another page of the website without loading everything again. */
export function goTo(path: string): void {
  if (path === location.pathname) return window.scrollTo(0, 0)
  history.pushState(null, '', path)
  window.dispatchEvent(new Event(OPENED))
}

/** Calls `react` when another page opens, also through the back button. Returns the way to stop. */
export function onPage(react: () => void): () => void {
  const events = [OPENED, 'popstate']
  for (const event of events) window.addEventListener(event, react)
  return () => {
    for (const event of events) window.removeEventListener(event, react)
  }
}

/** Lets plain clicks on our own links open the page in place. Everything else stays with the browser. */
export function followLink(event: MouseEvent): void {
  const link = (event.target as Element).closest?.('a')
  const isPlain = event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
  if (!link || !isPlain || event.defaultPrevented || link.target || link.origin !== location.origin) return
  // A payment link has its own page.
  if (link.hash || link.pathname === '/pay' || !isPage(link.pathname)) return
  event.preventDefault()
  goTo(link.pathname)
}
