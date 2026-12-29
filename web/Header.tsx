import { useEffect, useRef, useState } from 'react'
import { ART } from './art.ts'
import { PRODUCT_NAME, TOOLS, type Pillar, type ToolId } from './copy.ts'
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
        <a href={toolPath('bite')} className="main go" onClick={close}>
          Test a token
        </a>
      </div>
    </header>
  )
}
