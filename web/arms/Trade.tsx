import { useEffect, useRef, useState, type FormEvent } from 'react'
import { erc20Abi, formatEther, formatUnits } from 'viem'
import { readAmount } from '../../src/account/amount.ts'
import type { Pool } from '../../src/bite/trade.ts'
import type { Verdict } from '../../src/bite/types.ts'
import { isTradingOpen } from '../../src/trade/open.ts'
import type { Side } from '../../src/trade/plan.ts'
import { runTrade, type TradeResult } from '../../src/trade/run.ts'
import { buyLock, lowest, tasteTrade, type Taste } from '../../src/trade/taste.ts'
import { ink } from '../client.ts'
import { AMOUNT, TRADE } from '../copy.ts'
import { Connect, useWallet, type Wallet } from '../useWallet.tsx'
import type { ArmProps } from './parts.tsx'
import { Untrusted } from './Untrusted.tsx'

/** After this time the check of the token is too old to buy on it. */
const FRESH_MS = 10 * 60_000
/** A loss that people should see before they buy. The lock itself comes much later. */
const HIGH_LOSS_BPS = 500
type Props = {
  /** Trades from this address and not from the connected wallet. */ as?: Wallet | undefined
  pool: Pool
  verdict: Verdict
  checkedAt: number
  onMood: ArmProps['onMood']
}
type Token = { symbol: string; decimals: number; held: bigint; eth: bigint }

const short = (amount: bigint, decimals: number): string => {
  const [whole, part = ''] = formatUnits(amount, decimals).split('.')
  // Enough digits to compare two amounts, also for tokens that cost very little or very much.
  const digits = part.slice(0, whole === '0' ? Math.max(6, part.search(/[1-9]/) + 4) : 4).replace(/0+$/, '')
  return digits ? `${whole}.${digits}` : whole!
}

/** Buys and sells in the pool that was checked. A purchase needs a clean and fresh check. Selling is never locked. */
export function Trade(props: Props) {
  const { wallet: connected, ...rest } = useWallet(),
    wallet = props.as ?? connected,
    [open, setOpen] = useState<boolean>()
  useEffect(() => {
    let on = true
    void isTradingOpen().then((is) => {
      if (on) setOpen(is)
    })
    return () => {
      on = false
    }
  }, [])
  return (
    <section className="trade" aria-label={TRADE.label}>
      <h3>{props.verdict === 'no-danger-found' ? TRADE.title : TRADE.titleSell}</h3>
      {open === undefined ? (
        <p role="status">{TRADE.looking}</p>
      ) : !open ? (
        <p>{TRADE.closed}</p>
      ) : wallet ? (
        <Desk key={wallet.address} wallet={wallet} {...props} />
      ) : (
        <>
          <p>{TRADE.intro}</p>
          <Connect {...rest} />
        </>
      )}
    </section>
  )
}

function Desk({ wallet, pool, verdict, checkedAt, onMood }: Props & { wallet: Wallet }) {
  const mayBuy = verdict === 'no-danger-found',
    owner = wallet.address
  const [side, setSide] = useState<Side>(mayBuy ? 'buy' : 'sell'),
    [text, setText] = useState(''),
    [loose, setLoose] = useState(false)
  const [token, setToken] = useState<Token | 'unread'>(),
    [round, setRound] = useState(0),
    [wrong, setWrong] = useState<string>()
  const [preview, setPreview] = useState<{ amount: bigint; taste: Taste }>(),
    [busy, setBusy] = useState(false),
    [step, setStep] = useState<string>(),
    [end, setEnd] = useState<TradeResult>()
  const atWork = useRef(false)
  useEffect(() => {
    let on = true
    const read = <T extends 'symbol' | 'decimals'>(functionName: T) =>
      ink.readContract({ address: pool.token, abi: erc20Abi, functionName })
    void Promise.all([
      read('symbol').catch(() => 'tokens'),
      read('decimals'),
      ink.readContract({ address: pool.token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] }),
      ink.getBalance({ address: owner }),
    ]).then(
      ([symbol, decimals, held, eth]) => {
        if (on) setToken({ symbol: String(symbol), decimals: Number(decimals), held, eth })
      },
      () => {
        if (on) setToken('unread')
      },
    )
    return () => {
      on = false
    }
  }, [round])
  if (!token) return <p role="status">{TRADE.reading}</p>
  if (token === 'unread')
    return (
      <>
        <p role="status">{TRADE.unread}</p>
        <p className="actions">
          <button
            type="button"
            onClick={() => {
              setToken(undefined)
              setRound((n) => n + 1)
            }}
          >
            {TRADE.again}
          </button>
        </p>
      </>
    )

  const { decimals, held, eth } = token,
    buying = side === 'buy',
    symbol = <Untrusted text={token.symbol} max={16} />
  /** One thing at a time, however often a button is pressed. */
  const once = async (work: () => Promise<void>) => {
    if (atWork.current) return
    atWork.current = true
    setBusy(true)
    setWrong(undefined)
    try {
      await work()
    } catch {
      setWrong(TRADE.noAnswer)
      onMood('unsure')
    } finally {
      atWork.current = false
      setBusy(false)
      setStep(undefined)
    }
  }
  /** Null means that this trade is not offered. The reason is on the screen by then. */
  const tryOut = async (amount: bigint): Promise<Taste | null> => {
    const refuse = (why: string) => {
      setPreview(undefined)
      setWrong(why)
      onMood('unsure')
      return null
    }
    if (buying && Date.now() - checkedAt > FRESH_MS) return refuse(TRADE.old)
    onMood('tasting')
    const taste = await tasteTrade(ink, { pool, side, amount, owner }),
      lock = buying ? buyLock(verdict, taste) : 'refused' in taste ? taste.refused : null
    if (lock !== null || 'refused' in taste)
      return refuse(`${buying ? TRADE.lockedBuy : TRADE.lockedSell} ${lock}.`)
    setPreview({ amount, taste })
    onMood('calm')
    return taste
  }
  const ask = (event: FormEvent) => {
    event.preventDefault()
    const amount = readAmount(text, buying ? 18 : decimals)
    if (amount === 'comma') return setWrong(AMOUNT.comma)
    if (amount === 'too-fine' || amount === null || amount <= 0n) return setWrong(TRADE.badAmount)
    void once(async () => {
      await tryOut(amount)
    })
  }
  const go = ({ amount, taste: seen }: NonNullable<typeof preview>) =>
    once(async () => {
      const least = (amount: bigint) => lowest(amount, loose ? 300 : 100),
        minimum = least(seen.receive)
      // The preview can be minutes old. A trap that was switched on since then has to be found now.
      const now = await tryOut(amount)
      if (!now) return
      // The buyer agreed to both numbers: what arrives, and what a sale would bring.
      if (now.receive < minimum || (now.back ?? 0n) < least(seen.back ?? 0n)) {
        setWrong(TRADE.moved)
        onMood('unsure')
        return
      }
      const result = await runTrade(
        wallet.provider,
        ink,
        { pool, side, owner, amount, minimum },
        { isOpen: isTradingOpen, onStep: (name) => setStep(TRADE.step[name]) },
      )
      setEnd(result)
      onMood(result.state === 'done' ? 'pleased' : 'unsure')
    })
  const restart = () => {
    setEnd(undefined)
    setPreview(undefined)
    setText('')
    setToken(undefined)
    setRound((n) => n + 1)
    onMood('calm')
  }

  if (end) {
    const told = TRADE.end[end.state]
    return (
      <>
        <p role="status" className={`outcome ${end.state === 'done' ? 'plain' : 'unsure'}`}>
          {told.title}
        </p>
        <p>{told.text}</p>
        {'hash' in end && (
          <p>
            <a href={`https://explorer.inkonchain.com/tx/${end.hash}`} target="_blank" rel="noreferrer">
              {TRADE.receipt}
            </a>
          </p>
        )}
        {end.state !== 'unknown' && (
          <p className="actions">
            <button type="button" className="main" onClick={restart}>
              {end.state === 'done' ? TRADE.more : TRADE.retry}
            </button>
          </p>
        )}
      </>
    )
  }
  const loss = buying && preview ? (preview.taste.lossBps ?? 0) : 0
  return (
    <>
      {mayBuy && (
        <p className="actions" role="group" aria-label={TRADE.side}>
          {(['buy', 'sell'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={side === s}
              disabled={busy}
              onClick={() => {
                setSide(s)
                setPreview(undefined)
                setText('')
                setWrong(undefined)
              }}
            >
              {TRADE[s]}
            </button>
          ))}
        </p>
      )}
      <form className="form" onSubmit={ask}>
        <label>
          {buying ? TRADE.howMuchEth : TRADE.howMuchTokens}
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setPreview(undefined)
            }}
            inputMode="decimal"
            autoComplete="off"
            placeholder={buying ? '0.01' : '100'}
            required
          />
        </label>
        <p className="under note">
          {TRADE.have}{' '}
          {buying ? (
            `${short(eth, 18)} ETH`
          ) : (
            <>
              {short(held, decimals)} {symbol}
            </>
          )}
          {!buying && held > 0n && (
            <>
              {' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  setText(formatUnits(held, decimals))
                  setPreview(undefined)
                }}
              >
                {TRADE.all}
              </button>
            </>
          )}
        </p>
        <label className="tick">
          <input type="checkbox" checked={loose} onChange={(e) => setLoose(e.target.checked)} />
          <span>{TRADE.loose}</span>
        </label>
        <p role="alert" className="wrong">
          {wrong && <Untrusted text={wrong} max={260} />}
        </p>
        {!preview && (
          <button type="submit" className="main" aria-busy={busy} disabled={busy}>
            {busy ? TRADE.trying : TRADE.tryOut}
          </button>
        )}
      </form>
      {preview && (
        <>
          <dl className="facts">
            <div>
              <dt>{TRADE.pay}</dt>
              <dd>
                {buying ? (
                  `${formatEther(preview.amount)} ETH`
                ) : (
                  <>
                    {short(preview.amount, decimals)} {symbol}
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>{TRADE.get}</dt>
              <dd>
                {buying ? (
                  <>
                    {short(preview.taste.receive, decimals)} {symbol}
                  </>
                ) : (
                  `${short(preview.taste.receive, 18)} ETH`
                )}
              </dd>
            </div>
            {buying && (
              <div>
                <dt>{TRADE.back}</dt>
                <dd>
                  {short(preview.taste.back ?? 0n, 18)} ETH, {(loss / 100).toFixed(1)}% less
                </dd>
              </div>
            )}
          </dl>
          {loss > HIGH_LOSS_BPS && <p className="warn">{TRADE.highLoss}</p>}
          <p className="actions">
            <button
              type="button"
              className="main"
              aria-busy={busy}
              disabled={busy}
              onClick={() => void go(preview)}
            >
              {busy ? (step ?? TRADE.trying) : buying ? TRADE.buyNow : TRADE.sellNow}
            </button>
          </p>
          <p className="note">{TRADE.fee}</p>
        </>
      )}
    </>
  )
}
