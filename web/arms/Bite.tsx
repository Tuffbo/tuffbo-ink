import { useEffect, useRef, useState } from 'react'
import { isAddress, type Address } from 'viem'
import { tasteAgain, type Change } from '../../src/bite/again.ts'
import { bite } from '../../src/bite/bite.ts'
import type { Pool } from '../../src/bite/trade.ts'
import type { BiteReport, CheckId, Finding } from '../../src/bite/types.ts'
import { withCase } from '../../src/siren/case.ts'
import { ink } from '../client.ts'
import { BITE } from '../copy.ts'
import { knownToken } from '../known.ts'
import { lastTaste, rememberTaste, type Taste } from '../memory.ts'
import { Ask, useLatest, Verdict, type ArmProps } from './parts.tsx'
import type { Wallet } from '../useWallet.tsx'
import { Trade } from './Trade.tsx'
import { Untrusted } from './Untrusted.tsx'
import { useCopy } from './useCopy.ts'
import { toolPath } from '../route.ts'
import { caseOf } from '../siren.ts'

/** A real token that all checks can finish. We neither know its makers nor recommend it. */
const EXAMPLE = '0xcf010BA185Fd6ee6027b141e2C32614D673f8258'
const ORDER: CheckId[] = ['sell', 'theft', 'drain', 'impostor']
const MOOD = { danger: 'alarmed', 'no-danger-found': 'pleased', 'cannot-check': 'unsure' } as const
const TONE = { danger: 'danger', 'no-danger-found': 'plain', 'cannot-check': 'unsure' } as const
type Result =
  | {
      report: BiteReport & { pool?: Pool }
      at?: number
      block?: string
      before?: Taste
      again?: { then: BiteReport; changed: Change; block: string }
    }
  | { bad: string }

const failed = (token: string): BiteReport => ({
  token: token as Address,
  verdict: 'cannot-check',
  findings: [{ check: 'sell', status: 'unknown', evidence: 'the check did not finish' }],
})
const money = (usd: number) => `$${Math.round(usd).toLocaleString('en-US')}`

export function Bite({ rest: linked, given, onMood, as }: ArmProps & { as?: Wallet }) {
  const [rest] = useState(given ? [given.trim()] : linked)
  const { busy, result, run } = useLatest<Result>(),
    [seen, setSeen] = useState<Finding[]>([]),
    { copied, copy, reset } = useCopy(),
    [preset, setPreset] = useState<{ text: string }>()
  const start = (work: (onFinding: (f: Finding) => void) => Promise<Result>) => {
    setSeen([])
    reset()
    onMood('tasting')
    return run(async (isLatest) => {
      const answer = await work((f) => {
        if (isLatest()) setSeen((all) => [...all, f])
      })
      if (isLatest()) onMood('bad' in answer ? 'unsure' : MOOD[answer.report.verdict])
      return answer
    })
  }
  const taste = (token: string) =>
    start(async (onFinding) => {
      const before = lastTaste(token)
      const [tested, block, robbed] = await Promise.all([
        bite(ink, token, { onFinding }).catch(() => failed(token)),
        ink.getBlockNumber().then(String, () => undefined),
        isAddress(token, { strict: false }) ? caseOf(token) : undefined,
      ])
      const report = withCase(tested, robbed)
      if (block && report.verdict !== 'cannot-check')
        rememberTaste({ token: report.token, block, danger: report.verdict === 'danger' })
      return { report, at: Date.now(), ...(block && { block }), ...(before && { before }) }
    })
  const compare = (token: string, block: string) =>
    start(async () => {
      if (!isAddress(token) || !/^[1-9]\d{0,11}$/.test(block)) return { bad: BITE.badBlock }
      try {
        const { then, now, changed } = await tasteAgain(ink, token, BigInt(block))
        return { report: now, again: { then, changed, block } }
      } catch {
        return { report: failed(token) }
      }
    })
  // A link opens the check that it names. It is run again here, whatever the link says.
  const opened = useRef(false)
  useEffect(() => {
    const [token, block] = rest
    if (opened.current || !token) return
    opened.current = true
    void (block === undefined ? taste(token) : compare(token, block))
  })
  const done = result && !('bad' in result) ? result : undefined,
    report = done?.report,
    known = report && knownToken(report.token)
  const share = () =>
    copy(location.origin + toolPath('bite', report!.token, String(done!.again?.block ?? done!.block)))
  return (
    <>
      <p>{BITE.intro}</p>
      <Ask
        label="Token address"
        button="Taste"
        busy={busy}
        initial={rest[0] ?? ''}
        {...(preset && { preset })}
        onAsk={taste}
      >
        {!result && !busy && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setPreset({ text: EXAMPLE })
              void taste(EXAMPLE)
            }}
          >
            Try it with a real token
          </button>
        )}
      </Ask>
      <Verdict {...(report && { tone: TONE[report.verdict] })}>
        {busy
          ? 'Tasting. This can take up to half a minute.'
          : result && 'bad' in result
            ? result.bad
            : done?.again
              ? BITE.change[done.again.changed]
              : report && BITE.verdict[report.verdict]}
      </Verdict>
      {busy && <Findings findings={seen} waiting />}
      {done && report && (
        <>
          {done.again && (
            <p>
              Then, at block {Number(done.again.block).toLocaleString('en-US')}:{' '}
              {BITE.verdict[done.again.then.verdict]}. Now: {BITE.verdict[report.verdict]}. {BITE.againNote}
            </p>
          )}
          <p>
            {known && report.verdict === 'cannot-check' ? BITE.known(known.name) : BITE.next[report.verdict]}
          </p>
          <Findings findings={report.findings} />
          <Notices report={report} />
          {report.pool && done.at !== undefined && (
            <Trade
              key={`${report.token}${done.at}`}
              as={as}
              pool={report.pool}
              verdict={report.verdict}
              checkedAt={done.at}
              onMood={onMood}
            />
          )}
          <p className="actions">
            {done.before && (
              <button type="button" onClick={() => void compare(report.token, done.before!.block)}>
                Compare with your last taste
              </button>
            )}
            {(done.block ?? done.again) && (
              <button type="button" onClick={() => void share()}>
                {copied === 'yes' ? 'Link copied' : 'Copy a link to this check'}
              </button>
            )}
            <a className="button" href={toolPath('crowd', report.token)}>
              {BITE.crowd}
            </a>
          </p>
        </>
      )}
    </>
  )
}

function Findings({ findings, waiting }: { findings: Finding[]; waiting?: boolean }) {
  return (
    <ul className="findings">
      {ORDER.map((id) => {
        const finding = findings.find((f) => f.check === id)
        if (!finding && !waiting) return null
        return (
          <li key={id} className={finding?.status ?? 'waiting'}>
            <span>{BITE.check[id]}</span> <b>{finding ? BITE.found[id][finding.status] : 'checking'}</b>
            {finding && finding.status !== 'clear' && (
              <small>
                <Untrusted text={finding.evidence} max={260} />
              </small>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Notices({ report: { exit, twin, notChecked } }: { report: BiteReport }) {
  return (
    <>
      {notChecked && (
        <>
          <h3>Not checked</h3>
          <ul className="plain">
            {notChecked.map((gap) => (
              <li key={gap}>
                <Untrusted text={gap} max={260} />
              </li>
            ))}
          </ul>
        </>
      )}
      {twin === 'unknown' ? (
        <p>{BITE.twinUnknown}</p>
      ) : (
        twin && (
          <p>
            There is a larger token with the same symbol: <Untrusted text={twin.name} />, with{' '}
            {money(twin.usd)} in its pool instead of {money(twin.ownUsd)}. Make sure that you have the one
            that you want. Its address is <code>{twin.address}</code>
          </p>
        )
      )}
      {exit && exit !== 'no-extra-code' && <p>{BITE.exit[exit]}</p>}
    </>
  )
}
