import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from 'react'
import type { ArmProps } from './arms/parts.tsx'
import { Sheet } from './arms/Sheet.tsx'
import { PRODUCT_NAME, TOOLS, type ToolId } from './copy.ts'
import { Docs } from './Docs.tsx'
import { DOCS } from './docs.ts'
import { Footer } from './Footer.tsx'
import { Header } from './Header.tsx'
import { Home, type OpenTool } from './Home.tsx'
import { Mascot, type Mood } from './mascot/Mascot.tsx'
import { followLink, goTo, onPage } from './navigate.ts'
import { docsPath, readRoute, toolPath, type Route } from './route.ts'

type Screen = ComponentType<ArmProps>

/** Every tool is a file of its own, so that the first page does not wait for eleven tools. */
const LOAD: Record<ToolId, () => Promise<{ default: Screen }>> = {
  pay: async () => ({ default: (await import('./arms/Pay.tsx')).Pay }),
  dollars: async () => ({ default: (await import('./arms/Dollars.tsx')).Dollars }),
  bite: async () => ({ default: (await import('./arms/Bite.tsx')).Bite }),
  crowd: async () => ({ default: (await import('./arms/Crowd.tsx')).Crowd }),
  ghost: async () => ({ default: (await import('./arms/GhostTrade.tsx')).GhostTrade }),
  onetime: async () => ({ default: (await import('./arms/OneTime.tsx')).OneTime }),
  smell: async () => ({ default: (await import('./arms/Smell.tsx')).Smell }),
  letgo: async () => ({ default: (await import('./arms/LetGo.tsx')).LetGo }),
  watch: async () => ({ default: (await import('./arms/Watch.tsx')).Watch }),
  siren: async () => ({ default: (await import('./arms/Siren.tsx')).Siren }),
  shortlist: async () => ({ default: (await import('./arms/Shortlist.tsx')).Shortlist }),
}
const RELOADED = 'tuffbo.reloaded'
const NotLoaded: Screen = () => (
  <p role="alert">This tool could not be loaded. Check your connection, and then load the page again.</p>
)

/** After an update, an open page asks for files that are gone. Loading the page again brings the new version. */
async function reloadOnce(): Promise<{ default: Screen }> {
  const justDone = Date.now() - Number(sessionStorage.getItem(RELOADED)) < 60_000
  if (!justDone) {
    sessionStorage.setItem(RELOADED, String(Date.now()))
    location.reload()
  }
  return { default: NotLoaded }
}

const SCREENS = Object.fromEntries(
  Object.entries(LOAD).map(([tool, load]) => [tool, lazy(() => load().catch(reloadOnce))]),
) as unknown as Record<ToolId, LazyExoticComponent<Screen>>

export const loadTools = () => Promise.all(Object.values(LOAD).map((load) => load()))

const titleOf = (route: Route): string => {
  if (route.page === 'arm') return `${TOOLS[route.tool].name} | ${PRODUCT_NAME}`
  const topic = route.page === 'docs' && DOCS.find(({ id }) => id === route.topic)
  return topic ? `${topic.title} | ${PRODUCT_NAME}` : PRODUCT_NAME
}

export function App() {
  const [route, setRoute] = useState<Route>(() => readRoute(location.pathname))
  const [mood, setMood] = useState<Mood>('calm')
  const [given, setGiven] = useState<string>()
  const opener = useRef<string | null>(null)
  const wasOpen = useRef(false)

  // The tool on the screen may have found something, so the mood starts again only for another page.
  const at = useRef(location.pathname)
  const follow = useCallback(() => {
    if (at.current === location.pathname) return
    at.current = location.pathname
    setRoute(readRoute(location.pathname))
    setMood('calm')
    setGiven(undefined)
  }, [])
  useEffect(() => onPage(follow), [follow])
  useEffect(() => {
    document.addEventListener('click', followLink)
    return () => document.removeEventListener('click', followLink)
  }, [])
  useEffect(() => {
    document.title = titleOf(route)
  }, [route])

  // A screen takes what was given when it starts. Afterwards it is dropped, so that it can’t turn up in the next tool.
  const drop = useCallback(() => setGiven(undefined), [])
  const open: OpenTool = (tool, from, text) => {
    opener.current = from
    goTo(toolPath(tool))
    setGiven(text)
  }
  const openLimits = () => {
    opener.current = 'limits'
    goTo(docsPath('how'))
  }

  const isOpen = route.page !== 'home'
  // The focus returns to the button that opened the page.
  useEffect(() => {
    if (isOpen) window.scrollTo(0, 0)
    else if (wasOpen.current && opener.current)
      document.querySelector<HTMLElement>(`[data-opener="${opener.current}"]`)?.focus()
    wasOpen.current = isOpen
  }, [isOpen, route])

  return (
    <div className={isOpen ? 'page open' : 'page'}>
      <Header />
      <main>
        <div hidden={isOpen}>
          <Home mood={isOpen ? 'calm' : mood} open={open} onLimits={openLimits} />
        </div>
        {route.page === 'docs' && <Docs topic={route.topic} />}
        {route.page === 'arm' && (
          <div className="work">
            <Mascot mood={mood} />
            <Tool
              key={toolPath(route.tool, ...route.rest)}
              {...route}
              given={given}
              onStart={drop}
              onMood={setMood}
            />
          </div>
        )}
      </main>
      <Footer />
    </div>
  )
}

type ToolProps = {
  tool: ToolId
  rest: string[]
  given: string | undefined
  onStart(): void
  onMood(mood: Mood): void
}

function Tool({ tool, rest, given, onStart, onMood }: ToolProps) {
  const Screen = SCREENS[tool]
  const { name, line } = TOOLS[tool]
  return (
    <Sheet title={name} line={line} tool={tool} onClose={() => goTo('/')}>
      <Suspense fallback={<p role="status">Opening…</p>}>
        <Screen rest={rest} given={given} onMood={onMood} />
        <Started onStart={onStart} />
      </Suspense>
    </Sheet>
  )
}

/** Says when the screen beside it is there. */
function Started({ onStart }: { onStart(): void }) {
  useEffect(onStart, [onStart])
  return null
}
