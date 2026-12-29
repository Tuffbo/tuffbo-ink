import { useEffect, useRef, type ReactNode } from 'react'
import { LEAVES } from '../privacy.ts'
import type { ToolId } from '../copy.ts'

export function Sheet({
  title,
  line,
  tool,
  onClose,
  children,
}: {
  title: string
  line?: string
  tool?: ToolId
  onClose(): void
  children: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    heading.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [title])
  return (
    <section className="sheet" aria-label={title}>
      <header>
        <h2 ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <button type="button" className="quiet" onClick={onClose}>
          Close
        </button>
      </header>
      {line && <p className="line">{line}</p>}
      {children}
      {tool && <Leaves tool={tool} />}
    </section>
  )
}

function Leaves({ tool }: { tool: ToolId }) {
  const list = LEAVES[tool]
  return (
    <section className="leaves" aria-label="What leaves this device">
      <h3>What leaves this device</h3>
      {list.length === 0 ? (
        <p>Nothing leaves this device.</p>
      ) : (
        <dl>
          {list.map(({ to, what }) => (
            <div key={to}>
              <dt>{to}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
