import { useEffect, useState } from 'react'
import type { GuardState } from '../../src/guard/guard.ts'
import type { Case, SirenView } from '../../src/siren/case.ts'
import { SIREN } from '../copy.ts'
import { Dots } from '../Dots.tsx'
import { goTo } from '../navigate.ts'
import { toolPath } from '../route.ts'
import { heardFor, readSiren } from '../siren.ts'
import { ask, savedKey } from '../watch.ts'
import { Verdict, type ArmProps } from './parts.tsx'
import { Untrusted } from './Untrusted.tsx'

const REFRESH_MS = 15_000
const DAY_MS = 24 * 60 * 60_000
const day = (at: number) =>
  new Date(at).toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function Siren({ onMood }: ArmProps) {
  const [view, setView] = useState<SirenView | null>(),
    [round, setRound] = useState(0)
  useEffect(() => {
    let current = true
    void readSiren().then((answer) => {
      if (!current) return
      // A lost connection does not wipe out what is already on the page.
      setView((before) => answer ?? before ?? null)
      if (answer) onMood(answer.cases.some((c) => answer.at - c.lastAt < DAY_MS) ? 'alarmed' : 'calm')
    })
    const next = setTimeout(() => setRound((n) => n + 1), REFRESH_MS)
    return () => {
      current = false
      clearTimeout(next)
    }
  }, [round])
  const isRinging = view?.cases.some((found) => view.at - found.lastAt < DAY_MS)

  return (
    <>
      <p>{SIREN.intro}</p>
      <Verdict tone={!view ? (view === null ? 'unsure' : 'plain') : isRinging ? 'danger' : 'plain'}>
        {!view
          ? view === null
            ? SIREN.noAnswer
            : SIREN.asking
          : isRinging
            ? SIREN.ringing
            : view.at === 0
              ? SIREN.starting
              : SIREN.quiet(heardFor(view))}
      </Verdict>
      {view && view.read > 0 && (
        <p className="heard">{SIREN.read(view.read.toLocaleString('en-US'), heardFor(view))}</p>
      )}
      {view && view.cases.length > 0 && (
        <section>
          <h3>{SIREN.cases}</h3>
          {view.cases.map((found) => (
            <Theft key={found.token} found={found} />
          ))}
        </section>
      )}
      <Ring />
      <section>
        <h3>{SIREN.how.title}</h3>
        <ol className="steps">
          {SIREN.how.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="note">{SIREN.how.gaps}</p>
      </section>
    </>
  )
}

function Theft({ found }: { found: Case }) {
  const { token, name, thief, tx, firstAt, lastAt, victims, late } = found
  return (
    <article className="theft">
      <h4>
        <Untrusted text={name} max={24} /> <small>{day(firstAt)}</small>
      </h4>
      <p>
        {SIREN.facts(victims, Math.round((lastAt - firstAt) / DAY_MS))}
        {late !== undefined && ` ${SIREN.late(late, victims)}`}
      </p>
      {late !== undefined && <Dots all={victims} late={late} />}
      <dl>
        <dt>{SIREN.token}</dt>
        <dd>{token}</dd>
        <dt>{SIREN.thief}</dt>
        <dd>{thief}</dd>
      </dl>
      <p className="actions">
        <a
          className="button"
          href={`https://explorer.inkonchain.com/tx/${tx}`}
          target="_blank"
          rel="noreferrer"
        >
          {SIREN.see}
        </a>
        <button type="button" onClick={() => goTo(toolPath('bite', token))}>
          {SIREN.test}
        </button>
      </p>
    </article>
  )
}

/** The switch for holders who are signed in, and the way there for everybody else. */
function Ring() {
  const [state, setState] = useState<GuardState>()
  const send = async (request: Parameters<typeof ask>[0]) => {
    const answer = await ask({ ...request, key: savedKey() })
    if (!('problem' in answer)) setState(answer)
  }
  useEffect(() => void (savedKey() && send({ do: 'state' })), [])
  return (
    <section className="early">
      <h3>{SIREN.ring.title}</h3>
      <p>{state && !state.paused ? SIREN.ring.on : SIREN.ring.text}</p>
      {state && !state.paused ? (
        <>
          <label className="switch">
            <input
              type="checkbox"
              checked={state.sirens}
              onChange={(event) => void send({ do: 'sirens', on: event.target.checked })}
            />
            <span>{SIREN.ring.all}</span>
          </label>
          {!state.pushes && <p>{SIREN.ring.off}</p>}
        </>
      ) : (
        <p className="actions">
          <button type="button" className="main" onClick={() => goTo(toolPath('watch'))}>
            {SIREN.ring.button}
          </button>
        </p>
      )}
    </section>
  )
}
