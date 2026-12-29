import { useEffect, useRef } from 'react'
import { ART } from './art.ts'
import { TOOLS } from './copy.ts'
import { DOCS, type Topic } from './docs.ts'
import { docsPath, toolPath } from './route.ts'
import { TokenAddress } from './TokenAddress.tsx'

const GROUPS: Topic['group'][] = ['Start here', 'Step by step', 'Help']

export function Docs({ topic: id }: { topic: string }) {
  const at = Math.max(
      0,
      DOCS.findIndex((t) => t.id === id),
    ),
    topic = DOCS[at]!,
    next = DOCS[at + 1],
    heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [topic.id])
  return (
    <div className="docs">
      <nav className="contents" aria-label="Docs">
        {GROUPS.map((group) => (
          <section key={group}>
            <h2>{group}</h2>
            <ul>
              {DOCS.filter((t) => t.group === group).map((t) => (
                <li key={t.id}>
                  <a href={docsPath(t.id)} aria-current={t.id === topic.id ? 'page' : undefined}>
                    {t.title}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <article>
        {topic.tool && <img className="cover" src={ART[topic.tool]} width={800} height={800} alt="" />}
        <h1 ref={heading} tabIndex={-1}>
          {topic.title}
        </h1>
        <p className="lead">{topic.line}</p>
        {topic.tool && (
          <a className="main" href={toolPath(topic.tool)}>
            Open {TOOLS[topic.tool].name}
          </a>
        )}
        {topic.parts.map((part) => (
          <section key={part.title}>
            <h2>{part.title}</h2>
            {part.text?.map((t) => (
              <p key={t}>{t}</p>
            ))}
            {part.address && <TokenAddress />}
            {part.steps && (
              <ol>
                {part.steps.map((s) => (
                  <li key={s}>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
            )}
            {part.list && (
              <dl>
                {part.list.map(([name, text]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{text}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        ))}
        {next && (
          <a className="onward" href={docsPath(next.id)}>
            <span>Read next</span>
            <strong>{next.title}</strong>
          </a>
        )}
      </article>
    </div>
  )
}
