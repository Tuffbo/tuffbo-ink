import { useEffect, useRef } from 'react'
import { getAddress, isAddress } from 'viem'
import { crowd, type Crowd as Result } from '../../src/crowd/crowd.ts'
import { ink } from '../client.ts'
import { CROWD } from '../copy.ts'
import { Ask, useLatest, Verdict, type ArmProps } from './parts.tsx'
import { toolPath } from '../route.ts'

const TONE = {
  staged: 'danger',
  'one-door': 'unsure',
  'few-wallets': 'unsure',
  quiet: 'unsure',
  'cannot-check': 'unsure',
  'no-sign': 'plain',
} as const
const MOOD = {
  staged: 'alarmed',
  'one-door': 'unsure',
  'few-wallets': 'unsure',
  quiet: 'unsure',
  'cannot-check': 'unsure',
  'no-sign': 'pleased',
} as const

export function Crowd({ rest, given, onMood }: ArmProps) {
  const start = given?.trim() ?? rest[0],
    { busy, result, run } = useLatest<{ token: string; found: Result | null }>()
  const look = (text: string) => {
    onMood('tasting')
    return run(async (isLatest) => {
      const found = isAddress(text, { strict: false }) ? await crowd(ink, getAddress(text)) : null
      if (isLatest()) onMood(found ? MOOD[found.state] : 'unsure')
      return { token: text, found }
    })
  }
  const opened = useRef(false)
  useEffect(() => {
    if (!opened.current && start) {
      opened.current = true
      void look(start)
    }
  })
  const found = result?.found
  return (
    <>
      <p>{CROWD.intro}</p>
      <Ask label={CROWD.field} button={CROWD.button} busy={busy} initial={start ?? ''} onAsk={look} />
      <Verdict {...(found && { tone: TONE[found.state] })}>
        {busy ? CROWD.busy : result && (found ? CROWD.verdict[found.state] : CROWD.notAnAddress)}
      </Verdict>
      {!busy && found && (
        <>
          <p>{CROWD.next[found.state]}</p>
          {found.state !== 'cannot-check' && (
            <>
              {found.trades > 0 && <Doors share={found.share} trades={found.trades} />}
              <dl className="facts">
                <div>
                  <dt>{CROWD.trades}</dt>
                  <dd>
                    {found.trades}
                    {found.seconds !== undefined &&
                      ` in the last ${found.seconds > 3_600 ? `${Math.round(found.seconds / 3_600)} hours` : `${Math.round(found.seconds / 60)} minutes`}, the newest ones`}
                  </dd>
                </div>
                <div>
                  <dt>{CROWD.wallets}</dt>
                  <dd>{found.wallets}</dd>
                </div>
                {found.trades > 0 && (
                  <div>
                    <dt>{CROWD.busiest}</dt>
                    <dd>
                      {found.busiest} of {found.trades} trades
                    </dd>
                  </div>
                )}
                {found.door && (
                  <div>
                    <dt>{CROWD.door}</dt>
                    <dd>
                      <code>{found.door}</code>
                    </dd>
                  </div>
                )}
              </dl>
              <p className="note">{CROWD.limits}</p>
            </>
          )}
          {result && (
            <p className="actions">
              <a className="button" href={toolPath('bite', result.token)}>
                {CROWD.bite}
              </a>
            </p>
          )}
        </>
      )}
    </>
  )
}

/** Each square is one trade. The filled ones came through the same contract. */
function Doors({ share, trades }: { share: number; trades: number }) {
  const same = Math.round((share * trades) / 100)
  return (
    <figure className="doors">
      <div role="img" aria-label={`${same} of ${trades} trades came through one contract`}>
        {Array.from({ length: trades }, (_, i) => (
          <i key={i} className={i < same ? 'same' : ''} style={{ animationDelay: `${i * 12}ms` }} />
        ))}
      </div>
      <figcaption>
        <b>{share}%</b> {CROWD.share}
      </figcaption>
    </figure>
  )
}
