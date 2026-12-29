import { useEffect, useState, type ReactNode } from 'react'
import type { GuardState } from '../../src/guard/guard.ts'
import type { Entry, ShortlistView, TrapEntry } from '../../src/shortlist/list.ts'
import { SHORTLIST } from '../copy.ts'
import { Funnel } from '../Funnel.tsx'
import { goTo } from '../navigate.ts'
import { toolPath } from '../route.ts'
import { readShortlist } from '../shortlist.ts'
import { ask, savedKey } from '../watch.ts'
import { Verdict, type ArmProps } from './parts.tsx'
import { Untrusted } from './Untrusted.tsx'

const REFRESH_MS = 30_000
const dollars = (usd: number) => (usd < 1 ? 'less than $1' : `$${Math.round(usd).toLocaleString('en-US')}`)

export function Shortlist({ onMood }: ArmProps) {
  const [view, setView] = useState<ShortlistView | null>(),
    [round, setRound] = useState(0)
  useEffect(() => {
    let current = true
    void readShortlist().then((answer) => {
      if (!current) return
      // A lost connection does not wipe out what is already on the page.
      setView((before) => answer ?? before ?? null)
      onMood(answer?.list.length ? 'pleased' : 'calm')
    })
    const next = setTimeout(() => setRound((n) => n + 1), REFRESH_MS)
    return () => {
      current = false
      clearTimeout(next)
    }
  }, [round])

  return (
    <>
      <p>{SHORTLIST.intro}</p>
      {!view ? (
        <Verdict tone={view === null ? 'unsure' : 'plain'}>
          {view === null ? SHORTLIST.noAnswer : SHORTLIST.asking}
        </Verdict>
      ) : (
        <>
          <Funnel counts={view.counts} />
          {view.isHolder ? <Pings /> : <Early count={view.early} />}
          <Entries title={SHORTLIST.list.title} none={SHORTLIST.list.none} entries={view.list}>
            {(entry) => <Passed entry={entry} at={view.at} />}
          </Entries>
          <p className="note">{SHORTLIST.list.note}</p>
          <Entries title={SHORTLIST.traps.title} none={SHORTLIST.traps.none} entries={view.traps}>
            {(entry) => <Trap entry={entry} />}
          </Entries>
          {view.dry.length > 0 && (
            <Entries title={SHORTLIST.dry.title} none="" entries={view.dry}>
              {(entry) => (
                <>
                  <span>
                    <Untrusted text={entry.name} max={24} />
                  </span>
                  <small>{SHORTLIST.dry.left(dollars(entry.usd))}</small>
                </>
              )}
            </Entries>
          )}
        </>
      )}
    </>
  )
}

function Entries<T extends { token: string }>({
  title,
  none,
  entries,
  children,
}: {
  title: string
  none: string
  entries: T[]
  children(entry: T): ReactNode
}) {
  return (
    <section>
      <h3>{title}</h3>
      {entries.length === 0 ? (
        <p>{none}</p>
      ) : (
        <ul className="findings">
          {entries.map((entry) => (
            <li key={entry.token}>{children(entry)}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Passed({ entry, at }: { entry: Entry; at: number }) {
  return (
    <>
      <span>
        <strong>
          <Untrusted text={entry.name} max={24} />
        </strong>
      </span>
      <button
        type="button"
        aria-label={`${SHORTLIST.list.test}: ${entry.token}`}
        onClick={() => goTo(toolPath('bite', entry.token))}
      >
        {SHORTLIST.list.test}
      </button>
      <button
        type="button"
        aria-label={`${SHORTLIST.list.crowd}: ${entry.token}`}
        onClick={() => goTo(toolPath('crowd', entry.token))}
      >
        {SHORTLIST.list.crowd}
      </button>
      <small>
        {SHORTLIST.list.facts(
          dollars(entry.usd),
          Math.max(0, Math.round((at - entry.passedAt) / 60_000)),
          Math.max(0, Math.round((at - entry.testedAt) / 60_000)),
        )}
      </small>
    </>
  )
}

function Trap({ entry }: { entry: TrapEntry }) {
  return (
    <>
      <span>
        <strong>
          <Untrusted text={entry.name} max={24} />
        </strong>
        {'. '}
        {entry.dangers.map((danger) => SHORTLIST.traps.why[danger]).join(' ')}
      </span>
      <button
        type="button"
        aria-label={`${SHORTLIST.traps.see}: ${entry.token}`}
        onClick={() => goTo(toolPath('bite', entry.token))}
      >
        {SHORTLIST.traps.see}
      </button>
      <small>{SHORTLIST.traps.facts(dollars(entry.volume), entry.wasListed)}</small>
    </>
  )
}

/** For everybody without enough $TUFF: what they do not see yet. */
function Early({ count }: { count: number }) {
  return (
    <section className="early">
      <h3>{SHORTLIST.early.title(count)}</h3>
      <p>{SHORTLIST.early.text}</p>
      <p className="actions">
        <button type="button" className="main" onClick={() => goTo(toolPath('watch'))}>
          {SHORTLIST.early.button}
        </button>
      </p>
    </section>
  )
}

function Pings() {
  const [state, setState] = useState<GuardState>()
  const send = async (request: Parameters<typeof ask>[0]) => {
    const answer = await ask({ ...request, key: savedKey() })
    if (!('problem' in answer)) setState(answer)
  }
  useEffect(() => void send({ do: 'state' }), [])
  return (
    <section>
      <h3>{SHORTLIST.pings.title}</h3>
      <p>{SHORTLIST.pings.text}</p>
      {state && (
        <label className="switch">
          <input
            type="checkbox"
            checked={state.pings}
            onChange={(event) => void send({ do: 'pings', on: event.target.checked })}
          />
          <span>{SHORTLIST.pings.label}</span>
        </label>
      )}
      {state?.pings && !state.pushes && (
        <p className="actions">
          <span>{SHORTLIST.pings.off}</span>
          <button type="button" onClick={() => goTo(toolPath('watch'))}>
            {SHORTLIST.pings.turnOn}
          </button>
        </p>
      )}
    </section>
  )
}
