/** The address of each tool. The server answers these pages, and the website reads them. */
export const TOOL_PATHS = {
  pay: 'pay-link',
  dollars: 'dollar-account',
  bite: 'bite-first',
  crowd: 'fake-crowd',
  ghost: 'ghost-trade',
  onetime: 'one-time-address',
  smell: 'smell-the-address',
  letgo: 'let-go',
  watch: 'night-watch',
  shortlist: 'shortlist',
  siren: 'siren',
} as const

const PAGE = new RegExp(`^/(?:pay|docs(?:/[a-z]+)?|(?:${Object.values(TOOL_PATHS).join('|')})(?:/\\w+)*)?$`)

export const isPage = (path: string): boolean => PAGE.test(path)
