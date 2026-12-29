import { useEffect, useRef, useState, type FormEvent } from 'react'
import { concatHex, formatEther, keccak256, numberToHex, parseEther, type Address } from 'viem'
import { ghostAddress } from '../../src/ghost/address.ts'
import { afterRailgun, phraseFrom, type Balance, type Quote } from '../../src/ghost/kit.ts'
import { amountsFor, crowdLock, restAfter, type Lock } from '../../src/ghost/lock.ts'
import { LEAST_DEPOSIT, putIn, takeBack, takeOut } from '../../src/ghost/steps.ts'
import { DOLLARS } from '../../src/pay/dollars.ts'
import { findOneTime, nextIndex, type Used } from '../../src/shadow/find.ts'
import { keyWallet } from '../../src/shadow/keyWallet.ts'
import type { Keys } from '../../src/shadow/oneTime.ts'
import { isTradingOpen } from '../../src/trade/open.ts'
import { ink } from '../client.ts'
import { GHOST } from '../copy.ts'
import {
  carry,
  ethereum,
  findOffers,
  ghostsGiven,
  openGhost,
  rememberGhosts,
  warmUp,
  type Ghost,
} from '../ghost.ts'
import { Connect, useWallet, type Wallet } from '../useWallet.tsx'
import { Bite } from './Bite.tsx'
import { Move, Unlock } from './OneTime.tsx'
import { Verdict, type ArmProps } from './parts.tsx'

type Mood = ArmProps['onMood']
const eth = (amount: bigint): string =>
  `${Number(formatEther(amount))
    .toFixed(5)
    .replace(/\.?0+$/, '')} ETH`

export function GhostTrade({ onMood }: ArmProps) {
  const { wallet, ...rest } = useWallet(),
    who = wallet?.address
  useEffect(() => {
    if (who) warmUp()
  }, [who])
  return (
    <>
      <p>{GHOST.intro}</p>
      <ol className="steps">
        {GHOST.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {wallet ? (
        <Unlock key={wallet.address} wallet={wallet} onMood={onMood} words={GHOST}>
          {(keys) => <Rooms keys={keys} wallet={wallet} onMood={onMood} />}
        </Unlock>
      ) : (
        <Connect {...rest} />
      )}
    </>
  )
}

/** The private balance on Ethereum above, the new addresses on Ink below. The second works also when the first can’t be opened. */
function Rooms({ keys, wallet, onMood }: { keys: Keys; wallet: Wallet; onMood: Mood }) {
  const [ghost, setGhost] = useState<Ghost | 'loading' | 'failed'>('loading'),
    [round, setRound] = useState(0),
    [arrivals, setArrivals] = useState(0)
  useEffect(() => {
    let on = true,
      open: Ghost | undefined
    setGhost('loading')
    void openGhost(keys).then(
      (g) => {
        open = g
        if (on) setGhost(g)
        else void g.kit.close()
      },
      () => {
        if (on) setGhost('failed')
      },
    )
    return () => {
      on = false
      void open?.kit.close()
    }
  }, [keys, round])
  return (
    <>
      <h3>{GHOST.inside}</h3>
      {ghost === 'loading' ? (
        <Verdict>{GHOST.loading}</Verdict>
      ) : ghost === 'failed' ? (
        <>
          <Verdict tone="unsure">{GHOST.notLoaded}</Verdict>
          <p className="actions">
            <button type="button" onClick={() => setRound((n) => n + 1)}>
              {GHOST.again}
            </button>
          </p>
        </>
      ) : (
        <Inside
          ghost={ghost}
          keys={keys}
          wallet={wallet}
          onMood={onMood}
          onSent={() => setArrivals((n) => n + 1)}
        />
      )}
      <OnInk keys={keys} wallet={wallet} onMood={onMood} arrivals={arrivals} />
    </>
  )
}

type Room = { balance: Balance; lastDeposit: number | null }
function Inside({
  ghost: { kit, file },
  keys,
  wallet,
  onMood,
  onSent,
}: {
  ghost: Ghost
  keys: Keys
  wallet: Wallet
  onMood: Mood
  onSent(): void
}) {
  const [room, setRoom] = useState<Room | 'reading' | 'unread'>('reading'),
    [total, setTotal] = useState<bigint>(),
    [said, setSaid] = useState<{ text: string; good: boolean }>(),
    [busy, setBusy] = useState<string>()
  const [text, setText] = useState(''),
    [chosen, setChosen] = useState<bigint>(),
    [quote, setQuote] = useState<Quote>(),
    [anyway, setAnyway] = useState(false),
    atWork = useRef(false),
    alive = useRef(true),
    turn = useRef(0)
  const read = async () => {
    const mine = ++turn.current,
      current = () => alive.current && mine === turn.current
    setRoom('reading')
    setTotal(undefined)
    const next = await kit
      .balance((all) => current() && setTotal(all))
      .then(
        async (balance) => ({ balance, lastDeposit: await kit.lastDeposit() }),
        () => 'unread' as const,
      )
    if (current()) setRoom(next)
  }
  useEffect(() => {
    alive.current = true
    void read()
    return () => {
      alive.current = false
    }
  }, [kit])
  /** One thing at a time, because each one changes the same balance. */
  const once = async (
    doing: string,
    work: () => Promise<{ text: string; good: boolean } | undefined>,
    reread = true,
  ) => {
    if (atWork.current) return
    atWork.current = true
    setBusy(doing)
    setSaid(undefined)
    onMood('tasting')
    const end = await work().catch(() => ({ text: GHOST.end.failed, good: false }))
    atWork.current = false
    if (!alive.current) return
    setBusy(undefined)
    setSaid(end)
    onMood(!end ? 'calm' : end.good ? 'pleased' : 'unsure')
    if (reread) await read()
  }
  if (room === 'unread')
    return (
      <>
        <Verdict tone="unsure">{GHOST.unread}</Verdict>
        <p className="actions">
          <button type="button" onClick={() => void read()}>
            {GHOST.again}
          </button>
        </p>
      </>
    )
  const known = typeof room === 'object' ? room : undefined,
    ready = known?.balance.spendable ?? 0n,
    amounts = amountsFor(ready),
    amount = chosen !== undefined && amounts.includes(chosen) ? chosen : amounts.at(-1)
  const lockOf = (value: bigint): Lock => {
    const block = known?.lastDeposit ?? file.from,
      secret = BigInt(keccak256(concatHex([keys.view, numberToHex(block, { size: 8 })])))
    return crowdLock({
      note: { value: ready, secret, block, owners: [wallet.address] },
      amount: value,
      deposits: file.crowd.map(([who, v, b]) => ({ who: who as Address, value: BigInt(v), block: b })),
      head: file.head,
    })
  }
  const lock = amount === undefined ? undefined : lockOf(amount),
    rest = amount === undefined ? undefined : restAfter(ready - (quote?.fee ?? 0n), amount)
  const put = (event: FormEvent) => {
    event.preventDefault()
    let value = 0n
    try {
      value = parseEther(text.trim().replace(',', '.'))
    } catch {
      /* Refused below. */
    }
    if (value < LEAST_DEPOSIT) return setSaid({ text: GHOST.tooLittle, good: false })
    void once(GHOST.putting, async () => {
      const { state } = await putIn(wallet.provider, ethereum, {
        kit,
        owner: wallet.address,
        amount: value,
        isOpen: isTradingOpen,
      })
      return { text: state === 'done' ? GHOST.putDone : GHOST.end[state], good: state === 'done' }
    })
  }
  const ask = () =>
    once(
      GHOST.asking,
      async () => {
        const found = await findOneTime(ink, keys, [], ghostAddress),
          next = nextIndex(found.used, ghostsGiven(keys)),
          offers = await findOffers(kit.adapt)
        if (next === null || !offers.length)
          return { text: next === null ? GHOST.full : GHOST.noOffer, good: false }
        const made = await kit.quote(
          amount!,
          ghostAddress(keys, next).address,
          offers,
          ((await ethereum.getGasPrice()) * 13n) / 10n + 1n,
        )
        if (made.amount + made.fee > ready) return { text: GHOST.feeTooHigh(eth(made.fee)), good: false }
        setQuote(made)
        return undefined
      },
      false,
    )
  const go = (q: Quote) =>
    once(GHOST.sending, async () => {
      setQuote(undefined)
      const index = Array.from({ length: 400 }, (_, i) => i).find(
        (i) => ghostAddress(keys, i).address === q.to,
      )!
      const { state } = await takeOut(ethereum, {
        kit,
        quote: q,
        lock: lockOf(q.amount),
        anyway,
        carry,
        remember: () => rememberGhosts(keys, index + 1),
        isOpen: isTradingOpen,
      })
      if (state === 'done') onSent()
      return {
        text: GHOST.end[state === 'done' ? 'sent' : state === 'unknown' ? 'silent' : state],
        good: state === 'done',
      }
    })
  const back = () =>
    once(GHOST.backing, async () => {
      const { state } = await takeBack(wallet.provider, ethereum, {
        kit,
        owner: wallet.address,
        amount: ready,
      })
      return { text: state === 'done' ? GHOST.backDone : GHOST.end[state], good: state === 'done' }
    })
  return (
    <>
      <dl className="facts">
        <div>
          <dt>{known || total === undefined ? GHOST.ready : GHOST.total}</dt>
          <dd>{known ? eth(ready) : total === undefined ? '…' : eth(total)}</dd>
        </div>
        {!!known?.balance.waiting && (
          <div>
            <dt>{GHOST.waiting}</dt>
            <dd>{eth(known.balance.waiting)}</dd>
          </div>
        )}
        {!!known?.balance.change && (
          <div>
            <dt>{GHOST.change}</dt>
            <dd>{eth(known.balance.change)}</dd>
          </div>
        )}
      </dl>
      <Verdict tone={busy || said?.good || !said ? 'plain' : 'unsure'}>
        {busy ?? said?.text ?? (known ? undefined : total === undefined ? GHOST.reading : GHOST.checking)}
      </Verdict>
      {known?.balance.checked === false && !busy && <p className="wrong">{GHOST.notChecked}</p>}
      {quote && !busy && (
        <section className="quote" aria-label={GHOST.cost}>
          <dl className="facts">
            <div>
              <dt>{GHOST.arrives}</dt>
              <dd>{eth(quote.arrives)}</dd>
            </div>
            <div>
              <dt>{GHOST.fee}</dt>
              <dd>{eth(quote.fee)}</dd>
            </div>
            <div>
              <dt>{GHOST.keeps}</dt>
              <dd>{eth(quote.amount - quote.arrives)}</dd>
            </div>
            <div>
              <dt>{GHOST.to}</dt>
              <dd>
                <code>{quote.to}</code>
              </dd>
            </div>
          </dl>
          {rest?.onlyInPublic && <p className="wrong">{GHOST.restPublic(eth(rest.rest))}</p>}
          <p className="actions">
            <button type="button" className="main" onClick={() => void go(quote)}>
              {GHOST.send}
            </button>
            <button type="button" onClick={() => setQuote(undefined)}>
              {GHOST.cancel}
            </button>
          </p>
        </section>
      )}
      {known && !busy && !quote && (
        <>
          {amount !== undefined && lock && (
            <section className="form" aria-label={GHOST.out}>
              <h3>{GHOST.out}</h3>
              <label>
                {GHOST.howMuch}
                <select value={String(amount)} onChange={(e) => setChosen(BigInt(e.target.value))}>
                  {amounts.map((a) => (
                    <option key={String(a)} value={String(a)}>
                      {eth(a)}
                    </option>
                  ))}
                </select>
              </label>
              <p className="note">{GHOST.whyAmounts}</p>
              {lock.open ? (
                <>
                  <p>{GHOST.crowd(lock.have)}</p>
                  <p className="actions">
                    <button
                      type="button"
                      className="main"
                      onClick={() => {
                        setAnyway(false)
                        void ask()
                      }}
                    >
                      {GHOST.see}
                    </button>
                  </p>
                </>
              ) : lock.reason === 'crowd' ? (
                <>
                  <p className="wrong">{GHOST.few(lock.have, lock.need - lock.have)}</p>
                  <p className="actions">
                    <button
                      type="button"
                      onClick={() => {
                        setAnyway(true)
                        void ask()
                      }}
                    >
                      {GHOST.anyway}
                    </button>
                  </p>
                </>
              ) : (
                <p>{lock.reason === 'time' ? GHOST.wait(Math.ceil(lock.blocks / 5)) : GHOST.end.failed}</p>
              )}
            </section>
          )}
          <form className="form" onSubmit={put}>
            <h3>{GHOST.in}</h3>
            <label>
              {GHOST.howMuchIn}
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.05"
                required
              />
            </label>
            <p className="note">{GHOST.inNote}</p>
            <button type="submit" className={amount === undefined ? 'main' : undefined}>
              {GHOST.put}
            </button>
          </form>
          <p className="actions">
            {ready > 0n && (
              <button type="button" className="link" onClick={() => void back()}>
                {GHOST.back(eth(afterRailgun(ready)))}
              </button>
            )}
            <button type="button" className="link" onClick={() => void read()}>
              {GHOST.again}
            </button>
          </p>
          <p className="note">{GHOST.limits}</p>
          <Words keys={keys} />
        </>
      )}
    </>
  )
}

/** The way to the money without us, also when it is older than our history. */
function Words({ keys }: { keys: Keys }) {
  const [shown, setShown] = useState(false)
  return (
    <>
      <p className="actions">
        <button type="button" className="link" aria-expanded={shown} onClick={() => setShown(!shown)}>
          {shown ? GHOST.hideWords : GHOST.words}
        </button>
      </p>
      {shown && (
        <>
          <p className="wrong">{GHOST.wordsNote}</p>
          <p>
            <code>{phraseFrom(keys)}</code>
          </p>
        </>
      )}
    </>
  )
}

function OnInk({
  keys,
  wallet,
  onMood,
  arrivals,
}: {
  keys: Keys
  wallet: Wallet
  onMood: Mood
  arrivals: number
}) {
  const [found, setFound] = useState<Used[] | 'reading' | 'unread'>('reading'),
    [round, setRound] = useState(0),
    [at, setAt] = useState<{ used: Used; what: 'trade' | 'move'; as: Wallet }>()
  useEffect(() => {
    let on = true
    setFound('reading')
    void findOneTime(
      ink,
      keys,
      DOLLARS.map((d) => d.address),
      ghostAddress,
    ).then(
      (f) => {
        if (on) setFound(f.used)
      },
      () => {
        if (on) setFound('unread')
      },
    )
    return () => {
      on = false
    }
  }, [keys, round, arrivals])
  const go = (used: Used, what: 'trade' | 'move') => {
    const { address, key } = ghostAddress(keys, used.index)
    setAt({ used, what, as: { address, provider: keyWallet(ink, key) } })
  }
  const leave = () => {
    setAt(undefined)
    setRound((n) => n + 1)
    onMood('calm')
  }
  if (at) {
    const title = <h3>{at.what === 'trade' ? GHOST.trade : GHOST.move}</h3>
    if (at.what === 'move')
      return (
        <>
          {title}
          <Move
            keys={keys}
            used={at.used}
            wallet={wallet}
            onMood={onMood}
            onBack={leave}
            keyOf={ghostAddress}
          />
        </>
      )
    return (
      <>
        {title}
        <p>
          {GHOST.tradeNote} <code>{at.as.address}</code>
        </p>
        <Bite rest={[]} onMood={onMood} as={at.as} />
        <p className="actions">
          <button type="button" className="link" onClick={leave}>
            {GHOST.leave}
          </button>
        </p>
      </>
    )
  }
  // A new address that traded holds tokens that we can’t name, so it stays in the list without ETH.
  const list = typeof found === 'object' ? found : []
  return (
    <section aria-label={GHOST.onInk}>
      <h3>{GHOST.onInk}</h3>
      <Verdict tone={found === 'unread' ? 'unsure' : 'plain'}>
        {found === 'reading'
          ? GHOST.looking
          : found === 'unread'
            ? GHOST.inkUnread
            : list.length === 0
              ? GHOST.none
              : undefined}
      </Verdict>
      {list.map((used) => (
        <div className="paid" key={used.index}>
          <dl className="facts">
            <div>
              <dt>{GHOST.address}</dt>
              <dd>
                <code>{used.address}</code>
              </dd>
            </div>
            <div>
              <dt>{GHOST.holds}</dt>
              <dd>{eth(used.eth)}</dd>
            </div>
          </dl>
          <p className="actions">
            <button type="button" className="main" onClick={() => go(used, 'trade')}>
              {GHOST.trade}
            </button>
            <button type="button" onClick={() => go(used, 'move')}>
              {GHOST.move}
            </button>
          </p>
        </div>
      ))}
      <p className="actions">
        <button type="button" className="link" onClick={() => setRound((n) => n + 1)}>
          {GHOST.look}
        </button>
      </p>
    </section>
  )
}
