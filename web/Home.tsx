import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ink } from './client.ts'
import { ART } from './art.ts'
import scene from './art/hero.webp'
import { EXAMPLES, HOME, SITUATIONS, TOOLS, type Pillar, type ToolId } from './copy.ts'
import { detect, type Way } from './detect.ts'
import { CrowdDemo } from './CrowdDemo.tsx'
import coin from './art/token.webp'
import alarmed from './mascot/alarmed.webp'
import calm from './mascot/calm.webp'
import pleased from './mascot/pleased.webp'
import tasting from './mascot/tasting.webp'
import { Mascot } from './mascot/Mascot.tsx'
import type { Mood } from './mascot/Mascot.tsx'
import { docsPath, readRoute } from './route.ts'
import { TokenAddress } from './TokenAddress.tsx'
import type { Counts } from '../src/shortlist/list.ts'
import { Dots } from './Dots.tsx'
import { Funnel } from './Funnel.tsx'
import { readPublicShortlist } from './shortlist.ts'

/** Opens a tool. `given` is checked there at once. It is handed over in memory and never put into the link. */
export type OpenTool = (tool: ToolId, from: string, given?: string) => void
/** These have a large place of their own on the page. */
const ON_ITS_OWN: ToolId[] = ['watch', 'shortlist', 'siren']
const PILLARS: Pillar[] = ['Payments', 'Trading', 'Privacy', 'Security']

export function Home({ mood, open, onLimits }: { mood: Mood; open: OpenTool; onLimits(): void }) {
  const [reading, setReading] = useState(false),
    [chosen, setChosen] = useState<ToolId | null>(SITUATIONS[0]!.tool)
  return (
    <>
      <section className="hero">
        <div className="scene">
          <img src={scene} width={2048} height={1152} alt="" fetchPriority="high" />
          <Mascot mood={reading ? 'tasting' : mood} />
        </div>
        <div className="in pitch">
          <h1>{HOME.title}</h1>
          <p className="lead">{HOME.lead}</p>
          <Paste open={open} onReading={setReading} />
        </div>
      </section>
      <ul className="badges in">
        {HOME.facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>

      <section className="siren" aria-labelledby="siren">
        <div className="in">
          <div>
            <h2 id="siren">{HOME.siren.title}</h2>
            <p>{HOME.siren.text}</p>
            <Dots all={92} late={91} />
            <p>{HOME.siren.now}</p>
            <button type="button" className="main" data-opener="siren" onClick={() => open('siren', 'siren')}>
              {HOME.siren.button}
            </button>
          </div>
          <img src={ART.siren} width={800} height={800} alt="" loading="lazy" />
        </div>
      </section>

      <Sift open={open} />

      <section className="what in" aria-labelledby="what">
        <div>
          <h2 id="what">{HOME.what.title}</h2>
          <p>{HOME.what.text}</p>
        </div>
        <ol>
          {HOME.what.steps.map(({ title, text }, i) => (
            <li key={title}>
              <img src={[calm, tasting, pleased][i]} width={800} height={800} alt="" loading="lazy" />
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="situations in" aria-labelledby="situations">
        <h2 id="situations">{HOME.situations}</h2>
        <p className="under-title">{HOME.situationsText}</p>
        <ul>
          {SITUATIONS.map(({ text, problem, answer, button, tool }) => (
            <li key={tool} className={chosen === tool ? 'chosen' : undefined}>
              <h3>
                <button
                  type="button"
                  className="say"
                  aria-expanded={chosen === tool}
                  aria-controls={`answer-${tool}`}
                  onClick={() =>
                    setChosen(chosen === tool && matchMedia('(max-width: 859px)').matches ? null : tool)
                  }
                >
                  {text}
                </button>
              </h3>
              <div className="answer" id={`answer-${tool}`} hidden={chosen !== tool}>
                {chosen === tool && <Example tool={tool} />}
                <dl>
                  <dt>{HOME.problem}</dt>
                  <dd>{problem}</dd>
                  <dt>{HOME.solution}</dt>
                  <dd>{answer}</dd>
                </dl>
                <button
                  type="button"
                  className="main"
                  data-opener={`situation-${tool}`}
                  onClick={() => open(tool, `situation-${tool}`)}
                >
                  {button}
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className="now">
          <img src={alarmed} width={800} height={800} alt="" loading="lazy" />
          <div>
            <h3>{HOME.now.title}</h3>
            <p>{HOME.now.text}</p>
          </div>
        </div>
      </section>

      <section className="trap" aria-labelledby="trap">
        <div className="in">
          <div>
            <h2 id="trap">{HOME.trap.title}</h2>
            <p>{HOME.trap.text}</p>
            <button
              type="button"
              className="main"
              data-opener="trap-bite"
              onClick={() => open('bite', 'trap-bite')}
            >
              {HOME.trap.button}
            </button>
          </div>
          <div className="receipts">
            {HOME.trap.lanes.map(({ name, back, stamp, share, why }) => (
              <dl key={name} className={share ? 'receipt' : 'receipt stuck'}>
                <dt>{name}</dt>
                <dd>
                  <span>You put in</span>
                  <b>$100</b>
                </dd>
                <dd>
                  <span>You get back</span>
                  <b>{back}</b>
                </dd>
                <dd className="why">{why}</dd>
                <dd className="stamp" aria-hidden="true">
                  {stamp}
                </dd>
              </dl>
            ))}
            <p className="note">{HOME.trap.note}</p>
          </div>
        </div>
      </section>

      <section className="crowd" aria-labelledby="crowd">
        <div className="in">
          <CrowdDemo />
          <div>
            <h2 id="crowd">{HOME.crowd.title}</h2>
            <p>{HOME.crowd.text}</p>
            <button
              type="button"
              className="main"
              data-opener="crowd-ghost"
              onClick={() => open('ghost', 'crowd-ghost')}
            >
              {HOME.crowd.button}
            </button>
          </div>
        </div>
      </section>

      <section className="all in" aria-labelledby="all">
        <h2 id="all">{HOME.all}</h2>
        <p className="under-title">{HOME.allText}</p>
        <div className="pillars">
          {PILLARS.map((pillar) => (
            <section key={pillar} aria-labelledby={`pillar-${pillar}`}>
              <h3 id={`pillar-${pillar}`}>{pillar}</h3>
              <p>{HOME.pillars[pillar]}</p>
              <ul>
                {(Object.keys(TOOLS) as ToolId[])
                  .filter((id) => TOOLS[id].pillar === pillar && !ON_ITS_OWN.includes(id))
                  .map((id) => (
                    <li key={id}>
                      <button type="button" className="poster" data-opener={id} onClick={() => open(id, id)}>
                        <img src={ART[id]} width={800} height={800} alt="" loading="lazy" />
                        <span className="name">{TOOLS[id].name}</span>{' '}
                        <span className="line">{TOOLS[id].line}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
        <button type="button" className="night" data-opener="watch" onClick={() => open('watch', 'watch')}>
          <img src={ART.watch} width={800} height={800} alt="" loading="lazy" />
          <span>
            <span className="name">{TOOLS.watch.name}</span> <span className="big">{HOME.night.title}</span>{' '}
            <span className="line">{HOME.night.text}</span> <span className="go">{HOME.night.button}</span>
          </span>
        </button>
      </section>

      <section className="coin" aria-labelledby="token">
        <div className="in">
          <img src={coin} width={800} height={800} alt="" loading="lazy" />
          <div>
            <h2 id="token">{HOME.token.title}</h2>
            <p>{HOME.token.text}</p>
            <TokenAddress />
            <dl>
              {HOME.token.rows.map(([when, text]) => (
                <div key={when}>
                  <dt>{when}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
            <p className="status">{HOME.token.status}</p>
            <a href={docsPath('token')}>{HOME.token.more}</a>
          </div>
        </div>
      </section>

      <section className="twice" aria-labelledby="why">
        <div className="in">
          <h2 id="why">{HOME.why.title}</h2>
          <p>{HOME.why.text}</p>
          <div className="sides">
            {(
              [
                ['alone', alarmed],
                ['together', pleased],
              ] as const
            ).map(([side, picture]) => (
              <div key={side} className={side}>
                <img src={picture} width={800} height={800} alt="" loading="lazy" />
                <h3>{HOME.why[side].title}</h3>
                <ul>
                  {HOME.why[side].list.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="actions">
            <a className="main" href={docsPath('start')}>
              {HOME.why.guides}
            </a>
            <button type="button" className="second" data-opener="limits" onClick={onLimits}>
              {HOME.why.more}
            </button>
          </p>
        </div>
      </section>

      <section className="last" aria-labelledby="last">
        <div className="in">
          <div>
            <h2 id="last">{HOME.end.title}</h2>
            <p>{HOME.end.text}</p>
            <p className="actions">
              <button
                type="button"
                className="main"
                data-opener="end-bite"
                onClick={() => open('bite', 'end-bite')}
              >
                {HOME.end.check}
              </button>
              <button
                type="button"
                className="second"
                data-opener="end-pay"
                onClick={() => open('pay', 'end-pay')}
              >
                {HOME.end.pay}
              </button>
            </p>
          </div>
          <img src={pleased} width={800} height={800} alt="" loading="lazy" />
        </div>
      </section>
    </>
  )
}

/** The screen of a tool in small, so that a visitor sees what comes out before opening it. */
function Example({ tool }: { tool: ToolId }) {
  const { top, big, rows, stamp } = EXAMPLES[tool]
  return (
    <div className="example" aria-hidden="true">
      <div className="card">
        <span>{top}</span>
        {big && <strong>{big}</strong>}
        {rows.map(([name, value, tone]) => (
          <p key={name} className={tone}>
            <span>{name}</span>
            <b>{value}</b>
          </p>
        ))}
        {stamp && <em className="stamp">{stamp}</em>}
      </div>
      <small>{HOME.example}</small>
    </div>
  )
}

type State = 'ready' | 'reading' | Exclude<Way, 'bite' | 'smell'>

/** One field for everything. What it holds is dropped as soon as a tool takes it over. */
function Paste({ open, onReading }: { open: OpenTool; onReading(reading: boolean): void }) {
  const [text, setText] = useState(''),
    [state, setState] = useState<State>('ready')
  const turn = useRef(0)
  const change = (next: State) => {
    setState(next)
    onReading(next === 'reading')
  }
  const take = (tool: ToolId) => {
    turn.current++
    change('ready')
    setText('')
    open(tool, 'paste', text)
  }
  const check = async () => {
    if (!text.trim()) return
    const mine = ++turn.current
    change('reading')
    const way = await detect(ink, text)
    // The visitor may have typed on or opened something else in the meantime.
    if (mine !== turn.current || readRoute(location.pathname).page !== 'home') {
      if (mine === turn.current) change('ready')
      return
    }
    if (way === 'recovery-phrase' || way === 'private-key') setText('')
    if (way !== 'bite' && way !== 'smell') change(way)
    else take(way)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void check()
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void check()
    }
  }
  return (
    <form className="paste" onSubmit={submit}>
      <label htmlFor="paste">{HOME.field}</label>
      <div className="field">
        <textarea
          id="paste"
          rows={1}
          value={text}
          placeholder={HOME.empty}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-describedby="paste-note"
          data-opener="paste"
          onKeyDown={onKey}
          onChange={(event) => {
            turn.current++
            change('ready')
            setText(event.target.value)
          }}
        />
        <button type="submit" className="main" aria-busy={state === 'reading'}>
          {HOME.button}
        </button>
      </div>
      <div role="status">
        {state === 'reading' && <p>{HOME.reading}</p>}
        {(state === 'unread' || state === 'nothing') && <p>{HOME[state]}</p>}
        {(state === 'recovery-phrase' || state === 'private-key') && (
          <p className="verdict danger">{HOME.secret[state]}</p>
        )}
      </div>
      {state === 'unread' && (
        <p className="actions">
          <button type="button" className="second" onClick={() => take('bite')}>
            A token I want to buy
          </button>
          <button type="button" className="second" onClick={() => take('smell')}>
            An address I want to send to
          </button>
        </p>
      )}
      <p className="note" id="paste-note">
        {HOME.note}
      </p>
      <button type="button" className="link" data-opener="clicked" onClick={() => open('letgo', 'clicked')}>
        {HOME.clicked}
      </button>
    </form>
  )
}

/** What happened to the new tokens of today, in real numbers from our server. */
function Sift({ open }: { open: OpenTool }) {
  const [counts, setCounts] = useState<Counts>()
  useEffect(() => {
    let current = true
    void readPublicShortlist().then((view) => current && view && setCounts(view.counts))
    return () => {
      current = false
    }
  }, [])
  const number = (n: number) => n.toLocaleString('en-US')
  return (
    <section className="sift" aria-labelledby="sift">
      <div className="in">
        <img src={ART.shortlist} width={800} height={800} alt="" loading="lazy" />
        <div>
          <h2 id="sift">
            {counts ? HOME.sift.title(number(counts.launched), number(counts.passed)) : HOME.sift.noNumbers}
          </h2>
          <p>{HOME.sift.text}</p>
          {counts && <Funnel counts={counts} />}
          <p>{HOME.sift.holders}</p>
          <button
            type="button"
            className="main"
            data-opener="shortlist"
            onClick={() => open('shortlist', 'shortlist')}
          >
            {HOME.sift.button}
          </button>
        </div>
      </div>
    </section>
  )
}
