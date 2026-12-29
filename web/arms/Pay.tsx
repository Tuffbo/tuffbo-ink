import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getAddress, isAddress } from 'viem'
import { readAmount } from '../../src/account/amount.ts'
import { arrivals, type Arrival } from '../../src/pay/arrivals.ts'
import { DECIMALS, DOLLARS } from '../../src/pay/dollars.ts'
import { LEAST, LONGEST_NOTE, newId, readRequest, writeLink, type PayRequest } from '../../src/pay/link.ts'
import { ink } from '../client.ts'
import { AMOUNT, HOME, PAY } from '../copy.ts'
import { money } from '../money.ts'
import { Qr } from '../Qr.tsx'
import { useWallet } from '../useWallet.tsx'
import { AmountField } from './AmountField.tsx'
import type { ArmProps } from './parts.tsx'
import { useCopy } from './useCopy.ts'

type Made = { request: PayRequest; link: string; since: bigint | null }
const LOOK_MS = 6_000

export function Pay({ onMood }: ArmProps) {
  // The address never comes from the link of this page. Otherwise a stranger could send a page that asks for money for them.
  const [to, setTo] = useState(''),
    [amount, setAmount] = useState(''),
    [dollar, setDollar] = useState(DOLLARS[0]!),
    [note, setNote] = useState(''),
    [many, setMany] = useState(false)
  const [wrong, setWrong] = useState<string>(),
    [made, setMade] = useState<Made>(),
    { wallet, state, connect } = useWallet()
  useEffect(() => {
    if (wallet) setTo(wallet.address)
  }, [wallet])
  const make = async (event: FormEvent) => {
    event.preventDefault()
    const value = readAmount(amount, DECIMALS),
      address = to.trim(),
      refuse = (text: string) => {
        setWrong(text)
        onMood('unsure')
      }
    if (value === 'comma' || value === 'too-fine') return refuse(AMOUNT[value])
    if (value === null || value < LEAST) return refuse(AMOUNT.least)
    if (!isAddress(address))
      return refuse(isAddress(address, { strict: false }) ? PAY.typo : HOME.notAnAddress)
    const request: PayRequest = {
        to: getAddress(address),
        amount: value,
        dollar,
        ...(!many && { id: newId() }),
      },
      link = writeLink(location.origin, request, note.trim())
    // The same rules that the payer's page uses, so that no link is handed out that nobody can open.
    if (!readRequest(new URL(link).searchParams)) return refuse(PAY.unusable)
    setWrong(undefined)
    onMood('pleased')
    setMade({ request, link, since: await ink.getBlockNumber({ cacheTime: 0 }).catch(() => null) })
  }
  if (made)
    return (
      <Ready
        key={made.link}
        made={made}
        onBack={() => {
          setMade(undefined)
          onMood('calm')
        }}
        onMood={onMood}
      />
    )
  return (
    <form className="form" onSubmit={(event) => void make(event)}>
      <p>{PAY.intro}</p>
      <AmountField amount={amount} dollar={dollar} onAmount={setAmount} onDollar={setDollar} />
      <label>
        {PAY.to}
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
        <button type="button" className="link" onClick={() => void connect()}>
          {PAY.useWallet}
        </button>
        {state === 'no-wallet' && <span role="status"> {PAY.noWallet}</span>}
      </p>
      <label>
        {PAY.note}
        <input
          value={note}
          maxLength={LONGEST_NOTE}
          onChange={(e) => setNote(e.target.value)}
          autoComplete="off"
          placeholder={PAY.noteExample}
        />
      </label>
      <label className="tick">
        <input type="checkbox" checked={many} onChange={(e) => setMany(e.target.checked)} />
        <span>{PAY.many}</span>
      </label>
      <p role="alert" className="wrong">
        {wrong}
      </p>
      <button type="submit" className="main">
        {PAY.make}
      </button>
    </form>
  )
}

/** The finished link. It looks for the money by itself while this screen is open. */
function Ready({ made, onBack, onMood }: { made: Made; onBack(): void; onMood: ArmProps['onMood'] }) {
  const { request, link, since } = made,
    { copied, copy } = useCopy(),
    [found, setFound] = useState<{ list: Arrival[]; complete: boolean }>(),
    seen = useRef(0)
  useEffect(() => {
    if (since === null) return
    let timer: ReturnType<typeof setTimeout> | undefined,
      on = true
    const look = async () => {
      const next = await arrivals(ink, request.dollar, request.to, since).catch(() => null)
      if (!on) return
      if (next) {
        setFound(next)
        if (next.list.length > seen.current) {
          seen.current = next.list.length
          onMood('pleased')
        }
      }
      timer = setTimeout(look, LOOK_MS)
    }
    void look()
    return () => {
      on = false
      clearTimeout(timer)
    }
  }, [])
  const fits = found?.list.find(({ amount }) => amount === request.amount)
  return (
    <>
      <p role="status" className="verdict plain">
        {fits
          ? `${money(fits.amount)} ${request.dollar.symbol} arrived`
          : `Your link for ${money(request.amount)} ${request.dollar.symbol} is ready`}
      </p>
      <div className="ready">
        <Qr text={link} label={PAY.qr} />
        <div>
          <code className="made">{link}</code>
          <p className="actions">
            <button type="button" className="main" onClick={() => void copy(link)}>
              {copied === 'yes' ? PAY.copied : PAY.copy}
            </button>
            <button type="button" onClick={onBack}>
              {PAY.another}
            </button>
          </p>
          {copied === 'no' && <p role="status">{PAY.copyFailed}</p>}
          <p>{request.id ? PAY.sendOne : PAY.sendMany}</p>
        </div>
      </div>
      <h3>{PAY.arrived}</h3>
      {since === null ? (
        <p>{PAY.noWatch}</p>
      ) : !found?.list.length ? (
        <p>{PAY.waiting}</p>
      ) : (
        <ul className="findings">
          {found.list.map(({ from, amount, hash }) => (
            <li key={`${hash}${from}${amount}`}>
              <span>
                <b>
                  {money(amount)} {request.dollar.symbol}
                </b>{' '}
                from <code>{from}</code>
              </span>
              <a href={`https://explorer.inkonchain.com/tx/${hash}`} target="_blank" rel="noreferrer">
                {PAY.receipt}
              </a>
            </li>
          ))}
        </ul>
      )}
      {found && !found.complete && <p className="note">{PAY.incomplete}</p>}
      <p className="note">{PAY.programs}</p>
    </>
  )
}
