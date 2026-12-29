import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { formatEther, getAddress, isAddress, type Address } from 'viem'
import { DOLLARS } from '../../src/pay/dollars.ts'
import { emptyOut, type Emptied } from '../../src/shadow/emptyOut.ts'
import { findOneTime, nextIndex, type Used } from '../../src/shadow/find.ts'
import { payFee } from '../../src/shadow/moveToken.ts'
import type { Sent } from '../../src/wallet/sendAndWait.ts'
import { oneTime, openKeys, type Keys } from '../../src/shadow/oneTime.ts'
import { ink } from '../client.ts'
import { HOME, ONETIME, PAY } from '../copy.ts'
import { givenOut, rememberGiven } from '../given.ts'
import { money } from '../money.ts'
import { Qr } from '../Qr.tsx'
import { Connect, useWallet, type Wallet } from '../useWallet.tsx'
import { Ask, Verdict, type ArmProps } from './parts.tsx'
import { useCopy } from './useCopy.ts'

type Mood = ArmProps['onMood']
type Closed = Exclude<Awaited<ReturnType<typeof openKeys>>, Keys>

export function OneTime({ onMood }: ArmProps) {
  const { wallet, ...rest } = useWallet()
  return (
    <>
      <p>{ONETIME.intro}</p>
      {wallet ? (
        <Unlock key={wallet.address} wallet={wallet} onMood={onMood} words={ONETIME}>
          {(keys) => <Addresses keys={keys} wallet={wallet} onMood={onMood} />}
        </Unlock>
      ) : (
        <Connect {...rest} />
      )}
    </>
  )
}

/** The keys come from a signature and live only as long as this screen. */
export function Unlock({
  wallet,
  onMood,
  words,
  children,
}: {
  wallet: Wallet
  onMood: Mood
  words: { power: string; open: string }
  children(keys: Keys): ReactNode
}) {
  const [keys, setKeys] = useState<Keys>(),
    [state, setState] = useState<Closed | 'asking'>(),
    asking = useRef(false)
  const open = async () => {
    if (asking.current) return
    asking.current = true
    setState('asking')
    const answer = await openKeys(wallet.provider, wallet.address)
    asking.current = false
    if (typeof answer === 'object') {
      setKeys(answer)
      onMood('calm')
    } else {
      setState(answer)
      onMood('unsure')
    }
  }
  if (keys) return children(keys)
  return (
    <>
      <p className="note">{words.power}</p>
      <p className="actions">
        <button type="button" className="main" aria-busy={state === 'asking'} onClick={() => void open()}>
          {words.open}
        </button>
      </p>
      <p role="status" className="note">
        {state && ONETIME.closed[state]}
      </p>
    </>
  )
}

function Addresses({ keys, wallet, onMood }: { keys: Keys; wallet: Wallet; onMood: Mood }) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof findOneTime>> | 'reading' | 'unread'>(
      'reading',
    ),
    [round, setRound] = useState(0),
    [extra, setExtra] = useState<Address[]>([])
  const [given, setGiven] = useState(() => givenOut(keys)),
    [fresh, setFresh] = useState<number>(),
    [full, setFull] = useState(false),
    [wrong, setWrong] = useState(false),
    [moving, setMoving] = useState<number>()
  useEffect(() => {
    let current = true
    setFound('reading')
    void findOneTime(ink, keys, [...DOLLARS.map((d) => d.address), ...extra]).then(
      (f) => {
        if (current) setFound(f)
      },
      () => {
        if (current) setFound('unread')
      },
    )
    return () => {
      current = false
    }
  }, [round, extra])
  const list = typeof found === 'object' ? found : undefined,
    holding = list?.used.filter((u) => u.eth > 0n || u.tokens.length) ?? []
  const waiting = list
    ? Array.from({ length: given }, (_, i) => i)
        .filter((i) => i !== fresh && !list.used.some((u) => u.index === i))
        .reverse()
    : []
  const make = () => {
    const next = list && nextIndex(list.used, given)
    if (next === null || next === undefined) return setFull(true)
    // First remembered, then shown, so that no address is given out twice.
    rememberGiven(keys, next + 1)
    setGiven(next + 1)
    setFresh(next)
    onMood('pleased')
  }
  const target = holding.find((u) => u.index === moving)
  if (target)
    return (
      <Move
        key={target.index}
        keys={keys}
        used={target}
        wallet={wallet}
        onMood={onMood}
        onBack={() => {
          setMoving(undefined)
          setRound((n) => n + 1)
          onMood('calm')
        }}
      />
    )
  return (
    <>
      {fresh !== undefined && <Fresh key={fresh} address={oneTime(keys, fresh).address} />}
      {list && (
        <p className="actions">
          <button type="button" className={fresh === undefined ? 'main' : ''} onClick={make}>
            {ONETIME.make}
          </button>
        </p>
      )}
      {full && (
        <p role="alert" className="wrong">
          {ONETIME.full}
        </p>
      )}
      <h3>{ONETIME.money}</h3>
      <Verdict tone={found === 'unread' ? 'unsure' : 'plain'}>
        {found === 'reading'
          ? ONETIME.reading
          : found === 'unread'
            ? ONETIME.unread
            : holding.length
              ? ONETIME.found(holding.length)
              : ONETIME.none}
      </Verdict>
      {list && (list.unread > 0 || !list.complete) && <p className="wrong">{ONETIME.partly}</p>}
      {holding.map((u) => (
        <dl className="facts" key={u.index}>
          <div>
            <dt>{ONETIME.address}</dt>
            <dd>
              <code>{u.address}</code>
            </dd>
          </div>
          <div>
            <dt>{ONETIME.holds}</dt>
            <dd>{amounts(u).join(', ')}</dd>
          </div>
          <div>
            <dt />
            <dd>
              <button type="button" onClick={() => setMoving(u.index)}>
                {ONETIME.move}
              </button>
            </dd>
          </div>
        </dl>
      ))}
      {found !== 'reading' && (
        <p className="actions">
          <button type="button" onClick={() => setRound((n) => n + 1)}>
            {ONETIME.again}
          </button>
        </p>
      )}
      {waiting.length > 0 && (
        <details>
          <summary>{ONETIME.waiting(waiting.length)}</summary>
          <ul>
            {waiting.map((i) => (
              <li key={i}>
                <code>{oneTime(keys, i).address}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary>{ONETIME.other}</summary>
        <Ask
          label={ONETIME.token}
          button={ONETIME.look}
          note={ONETIME.tokenNote}
          onAsk={(text) => {
            const ok = isAddress(text, { strict: false })
            setWrong(!ok)
            if (ok) setExtra((all) => [...new Set([...all, getAddress(text)])])
          }}
        >
          {wrong && (
            <p role="alert" className="wrong">
              {HOME.notAnAddress}
            </p>
          )}
        </Ask>
      </details>
      <p className="note">{ONETIME.limits}</p>
    </>
  )
}

function amounts({ eth, tokens }: Used): string[] {
  return [
    ...tokens.map(({ token, amount }) => {
      const dollar = DOLLARS.find((d) => d.address === token)
      return dollar ? `${money(amount)} ${dollar.symbol}` : `${ONETIME.someToken} ${token}`
    }),
    ...(eth ? [`${Number(formatEther(eth)).toPrecision(4)} ETH`] : []),
  ]
}

function Fresh({ address }: { address: Address }) {
  const { copied, copy } = useCopy()
  return (
    <div className="ready">
      <Qr text={address} label={ONETIME.qr} />
      <div>
        <p>{ONETIME.ready}</p>
        <p>
          <code>{address}</code>
        </p>
        <p className="actions">
          <button type="button" className="main" onClick={() => void copy(address)}>
            {ONETIME.copy}
          </button>
        </p>
        <p role="status" className="note">
          {copied && ONETIME.copied[copied]}
        </p>
      </div>
    </div>
  )
}

type Step = 'ask' | 'moving' | 'paying' | Emptied | { fee: Exclude<Sent['state'], 'done'> }

export function Move({
  keys,
  used,
  wallet,
  onMood,
  onBack,
  keyOf = oneTime,
}: {
  keys: Keys
  used: Used
  wallet: Wallet
  onMood: Mood
  onBack(): void
  keyOf?: typeof oneTime
}) {
  const [to, setTo] = useState(''),
    [wrong, setWrong] = useState<string>(),
    [step, setStep] = useState<Step>('ask'),
    busy = useRef(false),
    { address, key } = keyOf(keys, used.index)
  const empty = async (target: Address) => {
    setStep('moving')
    onMood('tasting')
    const answer = await emptyOut(
      ink,
      key,
      used.tokens.map((t) => t.token),
      target,
    )
    setStep(answer)
    onMood(answer.state === 'done' && !answer.stuck.length ? 'pleased' : 'unsure')
  }
  const once = async (work: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true
    try {
      await work()
    } finally {
      busy.current = false
    }
  }
  const go = (event: FormEvent) => {
    event.preventDefault()
    const text = to.trim()
    if (!isAddress(text)) return setWrong(isAddress(text, { strict: false }) ? PAY.typo : HOME.notAnAddress)
    if (getAddress(text) === address) return setWrong(ONETIME.same)
    setWrong(undefined)
    void once(() => empty(getAddress(text)))
  }
  const fee = (missing: bigint) =>
    once(async () => {
      setStep('paying')
      const paid = await payFee(wallet.provider, ink, wallet.address, address, missing)
      if (paid.state !== 'done') {
        setStep({ fee: paid.state })
        return onMood('unsure')
      }
      await empty(getAddress(to.trim()))
    })
  const state = typeof step === 'object' && 'state' in step ? step : undefined,
    feeState = typeof step === 'object' && 'fee' in step ? step.fee : undefined
  const retry =
    step === 'ask' ||
    state?.state === 'failed' ||
    state?.state === 'fee-too-high' ||
    (feeState !== undefined && feeState !== 'unknown')
  return (
    <>
      <dl className="facts">
        <div>
          <dt>{ONETIME.address}</dt>
          <dd>
            <code>{address}</code>
          </dd>
        </div>
        <div>
          <dt>{ONETIME.holds}</dt>
          <dd>{amounts(used).join(', ')}</dd>
        </div>
      </dl>
      {retry && (
        <form className="form" onSubmit={go}>
          <p className="wrong">{ONETIME.warning}</p>
          <label>
            {ONETIME.to}
            <input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="0x…"
              required
            />
          </label>
          <p className="under">
            <button type="button" className="link" onClick={() => setTo(wallet.address)}>
              {ONETIME.mine}
            </button>
          </p>
          <p role="alert" className="wrong">
            {wrong}
          </p>
          <button type="submit" className="main">
            {ONETIME.now}
          </button>
        </form>
      )}
      <Verdict tone={state?.state === 'done' || step === 'moving' || step === 'paying' ? 'plain' : 'unsure'}>
        {step === 'moving'
          ? ONETIME.moving
          : step === 'paying'
            ? ONETIME.paying
            : feeState
              ? ONETIME.fee[feeState]
              : state && ONETIME.end[state.state]}
      </Verdict>
      {state?.state === 'done' && state.stuck.length > 0 && (
        <p className="wrong">
          {ONETIME.stuck}{' '}
          {state.stuck.map((t) => (
            <code key={t}>{t} </code>
          ))}
        </p>
      )}
      {state?.state === 'needs-eth' && (
        <>
          <p>{ONETIME.feeNote(Number(formatEther(state.missing)).toFixed(6))}</p>
          <p className="actions">
            <button type="button" className="main" onClick={() => void fee(state.missing)}>
              {ONETIME.payFee}
            </button>
          </p>
        </>
      )}
      {step !== 'moving' && step !== 'paying' && (
        <p className="actions">
          <button type="button" className="link" onClick={onBack}>
            {ONETIME.back}
          </button>
        </p>
      )}
    </>
  )
}
