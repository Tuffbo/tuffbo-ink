import { useEffect, useState, type FormEvent } from 'react'
import { formatEther, getAddress, isAddress } from 'viem'
import { readAmount } from '../../src/account/amount.ts'
import { readHoldings, type Holdings } from '../../src/account/holdings.ts'
import { DECIMALS, DOLLARS } from '../../src/pay/dollars.ts'
import { LEAST, newId, type PayRequest } from '../../src/pay/link.ts'
import { loadContacts, saveContact } from '../../src/wallet/contacts.ts'
import { ink } from '../client.ts'
import { AMOUNT, DOLLAR_ACCOUNT, HOME, PAY } from '../copy.ts'
import { money } from '../money.ts'
import { PayStep } from '../PayStep.tsx'
import { Connect, useWallet, type Wallet } from '../useWallet.tsx'
import { AmountField } from './AmountField.tsx'
import { Ask, type ArmProps } from './parts.tsx'
import { toolPath } from '../route.ts'

export function Dollars({ onMood }: ArmProps) {
  const { wallet, ...rest } = useWallet()
  return (
    <>
      <p>{DOLLAR_ACCOUNT.intro}</p>
      {wallet ? <Account key={wallet.address} wallet={wallet} onMood={onMood} /> : <Connect {...rest} />}
    </>
  )
}

function Account({ wallet, onMood }: { wallet: Wallet; onMood: ArmProps['onMood'] }) {
  const [held, setHeld] = useState<Holdings | 'reading' | 'unread'>('reading'),
    [round, setRound] = useState(0),
    [request, setRequest] = useState<PayRequest>(),
    [paid, setPaid] = useState(false)
  useEffect(() => {
    let current = true
    void readHoldings(
      ink,
      wallet.address,
      DOLLARS.map((d) => d.address),
    ).then(
      (h) => {
        if (current) setHeld(h)
      },
      () => {
        if (current) setHeld('unread')
      },
    )
    return () => {
      current = false
    }
  }, [round])
  const all = typeof held === 'object' && held.unread === 0 ? held : undefined,
    amountOf = (address: string) => all?.tokens.find((t) => t.token === address)?.amount ?? 0n
  return (
    <>
      <p role="status" className="verdict plain">
        {held === 'reading'
          ? DOLLAR_ACCOUNT.reading
          : all
            ? `$${money(DOLLARS.reduce((sum, d) => sum + amountOf(d.address), 0n))}`
            : DOLLAR_ACCOUNT.unread}
      </p>
      {all && (
        <dl className="facts">
          {DOLLARS.map((d) => (
            <div key={d.symbol}>
              <dt>{d.symbol}</dt>
              <dd>{money(amountOf(d.address))}</dd>
            </div>
          ))}
          <div>
            <dt>ETH</dt>
            <dd>{all.eth === null ? DOLLAR_ACCOUNT.noEth : Number(formatEther(all.eth)).toFixed(5)}</dd>
          </div>
        </dl>
      )}
      {held !== 'reading' && (
        <p className="actions">
          <button
            type="button"
            onClick={() => {
              setHeld('reading')
              setRound((n) => n + 1)
            }}
          >
            {DOLLAR_ACCOUNT.again}
          </button>
          <a className="button" href={toolPath('pay')}>
            {DOLLAR_ACCOUNT.receive}
          </a>
        </p>
      )}
      <h3>{DOLLAR_ACCOUNT.send}</h3>
      {request ? (
        <>
          <dl className="facts">
            <div>
              <dt>{DOLLAR_ACCOUNT.sending}</dt>
              <dd>
                {money(request.amount)} {request.dollar.symbol}
              </dd>
            </div>
            <div>
              <dt>{DOLLAR_ACCOUNT.to}</dt>
              <dd>
                <code>{request.to}</code>
              </dd>
            </div>
          </dl>
          <PayStep
            wallet={wallet}
            request={request}
            onMood={onMood}
            onPaid={() => {
              setPaid(true)
              setRound((n) => n + 1)
            }}
          />
          {paid && <SaveName address={request.to} />}
          <p className="actions">
            <button
              type="button"
              className="link"
              onClick={() => {
                setRequest(undefined)
                setPaid(false)
                onMood('calm')
              }}
            >
              {paid ? DOLLAR_ACCOUNT.next : DOLLAR_ACCOUNT.change}
            </button>
          </p>
        </>
      ) : (
        <SendForm onAsk={setRequest} />
      )}
    </>
  )
}

function SendForm({ onAsk }: { onAsk(request: PayRequest): void }) {
  const [to, setTo] = useState(''),
    [amount, setAmount] = useState(''),
    [dollar, setDollar] = useState(DOLLARS[0]!),
    [wrong, setWrong] = useState<string>(),
    [contacts] = useState(() => loadContacts())
  const go = (event: FormEvent) => {
    event.preventDefault()
    const value = readAmount(amount, DECIMALS),
      address = to.trim()
    if (value === 'comma' || value === 'too-fine') return setWrong(AMOUNT[value])
    if (value === null || value < LEAST) return setWrong(AMOUNT.least)
    if (!isAddress(address))
      return setWrong(isAddress(address, { strict: false }) ? PAY.typo : HOME.notAnAddress)
    // The number lets the dollar take this payment only once, however often it is tried.
    onAsk({ to: getAddress(address), amount: value, dollar, id: newId() })
  }
  return (
    <form className="form" onSubmit={go}>
      <label>
        {DOLLAR_ACCOUNT.to}
        <input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          list="saved"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="0x…"
          required
        />
      </label>
      <datalist id="saved">
        {contacts.map(({ name, address }) => (
          <option key={address} value={address}>
            {name}
          </option>
        ))}
      </datalist>
      <AmountField amount={amount} dollar={dollar} onAmount={setAmount} onDollar={setDollar} />
      <p role="alert" className="wrong">
        {wrong}
      </p>
      <button type="submit" className="main">
        {DOLLAR_ACCOUNT.check}
      </button>
    </form>
  )
}

function SaveName({ address }: { address: PayRequest['to'] }) {
  const [saved, setSaved] = useState(() => loadContacts().some((c) => c.address === address))
  return saved ? null : (
    <Ask
      label={DOLLAR_ACCOUNT.name}
      button={DOLLAR_ACCOUNT.save}
      note={DOLLAR_ACCOUNT.saveNote}
      onAsk={(name) => setSaved(saveContact({ name: name.slice(0, 40), address }))}
    />
  )
}
