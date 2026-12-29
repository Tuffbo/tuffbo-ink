import { TOOL_PATHS } from '../src/pages.ts'
import type { ToolId } from './copy.ts'

const PATHS: Record<ToolId, string> = TOOL_PATHS
const TOOL_IDS = Object.keys(PATHS) as ToolId[]

export type Route =
  { page: 'home' } | { page: 'arm'; tool: ToolId; rest: string[] } | { page: 'docs'; topic: string }

export const toolPath = (tool: ToolId, ...rest: string[]): string => ['', PATHS[tool], ...rest].join('/')
export const docsPath = (topic: string): string => `/docs/${topic}`

/** A link can open a tool, but it can never carry a result. */
export function readRoute(path: string): Route {
  const [, page, ...rest] = path.split('/')
  if (page === 'docs') return { page: 'docs', topic: rest[0] || 'start' }
  const tool = TOOL_IDS.find((id) => PATHS[id] === page)
  return tool ? { page: 'arm', tool, rest: rest.filter(Boolean) } : { page: 'home' }
}

/** The first links of the website had a "#" in them. They still open the right page. */
export function pathOfOldLink(hash: string): string | null {
  const [root, page, id = '', ...rest] = hash.split('?')[0]!.split('/')
  if (root !== '#') return null
  if (page === 'how') return docsPath('how')
  if (page === 'docs') return docsPath(id || 'start')
  const tool = page === 'arm' && TOOL_IDS.find((known) => known === id)
  return tool ? toolPath(tool, ...rest.filter(Boolean)) : '/'
}
