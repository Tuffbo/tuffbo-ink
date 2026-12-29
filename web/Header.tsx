import { useEffect, useRef, useState } from 'react'
import { ART } from './art.ts'
import { CODE, PRODUCT_NAME, TOOLS, X_ACCOUNT, type Pillar, type ToolId } from './copy.ts'
import { DOCS } from './docs.ts'
import head from './mascot/head.webp'
import { onPage } from './navigate.ts'
import { docsPath, toolPath } from './route.ts'

type Entry = { href: string; name: string; line: string; art?: string }
const PILLARS: Pillar[] = ['Payments', 'Trading', 'Privacy', 'Security']
export const MENUS: { name: string; entries: Entry[] }[] = [
  ...PILLARS.map((name) => ({
    name,
    entries: (Object.keys(TOOLS) as ToolId[])
      .filter((id) => TOOLS[id].pillar === name)
      .map((id) => ({ href: toolPath(id), name: TOOLS[id].name, line: TOOLS[id].line, art: ART[id] })),
  })),
  {
    name: 'Docs',
    entries: ['start', 'wallet', 'pay', 'token', 'trouble', 'how']
      .map((id) => DOCS.find((t) => t.id === id)!)
      .map((t) => ({
        href: docsPath(t.id),
        name: t.id === 'pay' ? 'Step-by-step guides' : t.title,
        line: t.id === 'pay' ? 'One guide for each of the eight tools' : t.line,
      })),
  },
]

/** The marks of X and GitHub, each on a field of 24 by 24. */
const ELSEWHERE = [
  {
    name: `${PRODUCT_NAME} on X`,
    href: X_ACCOUNT.href,
    mark: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  },
  {
    name: 'Our code on GitHub',
    href: CODE,
    mark: 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
  },
]

/** Five menus side by side on a wide screen. On a phone one button opens all of them. */
export function Header() {
  const [menu, setMenu] = useState<string | null>(null),
    [all, setAll] = useState(false),
    bar = useRef<HTMLElement>(null)
  const close = () => {
    setMenu(null)
    setAll(false)
  }
  useEffect(() => {
    if (menu === null && !all) return
    const outside = (event: Event) => {
      if (!bar.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    const stop = onPage(close)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      stop()
    }
  }, [menu, all])
  return (
    <header
      ref={bar}
      className={all ? 'bar unfolded' : 'bar'}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || (menu === null && !all)) return
        // Escape closes the menu here, and not the tool below it.
        event.stopPropagation()
        const from = menu === null ? 'menu-all' : `menu-${menu}`
        if (menu === null) setAll(false)
        else setMenu(null)
        document.getElementById(from)?.focus()
      }}
    >
      <div className="top">
        <a href="/" className="brand" onClick={close}>
          <img src={head} width={40} height={40} alt="" />
          {PRODUCT_NAME}
        </a>
        <button
          type="button"
          id="menu-all"
          className="unfold"
          aria-expanded={all}
          aria-controls="menus"
          onClick={() => {
            setMenu(null)
            setAll(!all)
          }}
        >
          {all ? 'Close' : 'Menu'}
        </button>
        <nav id="menus" aria-label="Main">
          {MENUS.map(({ name, entries }) => (
            <div key={name} className="menu">
              <button
                type="button"
                id={`menu-${name}`}
                aria-expanded={menu === name}
                aria-controls={`list-${name}`}
                onClick={() => setMenu(menu === name ? null : name)}
              >
                {name}
                <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true">
                  <path
                    d="M1.5 1.5 6 6l4.5-4.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <ul id={`list-${name}`} hidden={menu !== name}>
                {entries.map((entry) => (
                  <li key={entry.href}>
                    <a href={entry.href} onClick={close}>
                      {entry.art && <img src={entry.art} width={64} height={64} alt="" loading="lazy" />}
                      <span>
                        <strong>{entry.name}</strong> {entry.line}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="elsewhere">
          {ELSEWHERE.map(({ name, href, mark }) => (
            <a
              key={href}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={name}
              title={name}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d={mark} fill="currentColor" />
              </svg>
            </a>
          ))}
        </div>
        <a href={toolPath('bite')} className="main go" onClick={close}>
          Test a token
        </a>
      </div>
    </header>
  )
}
